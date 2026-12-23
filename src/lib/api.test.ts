import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError, postForm, postJson } from "./api";
import { PASSCODE_REJECTED_EVENT, setPasscode } from "./client-config";
import { browserSpeechIsWayOut, describeFailure, type Service } from "./failure-copy";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

interface Call {
  url: string;
  init: RequestInit;
}

/** Replaces fetch. Records every call and answers with `reply`. */
function stubFetch(reply: Response | (() => Promise<Response>)): Call[] {
  const calls: Call[] = [];
  const fn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return typeof reply === "function" ? reply() : reply;
  });
  vi.stubGlobal("fetch", fn);
  return calls;
}

const unreachable = () => Promise.reject(new TypeError("fetch failed"));

/** Node has no localStorage; this stands in for it. */
function stubStorage(): void {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  setPasscode("");
});

describe("postJson / postForm", () => {
  it("posts JSON and returns the parsed reply", async () => {
    const calls = stubFetch(json(200, { ok: true, n: 3 }));
    expect(await postJson<{ ok: boolean; n: number }>("/api/x", { a: 1 })).toEqual({ ok: true, n: 3 });
    expect(calls[0]!.url).toBe("/api/x");
    expect(calls[0]!.init.method).toBe("POST");
    expect((calls[0]!.init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
    expect(calls[0]!.init.body).toBe(JSON.stringify({ a: 1 }));
  });

  it("posts a form without forcing a content type, so the boundary is set for it", async () => {
    const calls = stubFetch(json(200, { text: "hi" }));
    const form = new FormData();
    form.append("file", new Blob(["x"]), "c.wav");
    expect(await postForm<{ text: string }>("/api/transcribe", form)).toEqual({ text: "hi" });
    expect(calls[0]!.init.body).toBe(form);
    expect(calls[0]!.init.headers ?? {}).not.toHaveProperty("Content-Type");
  });

  it("sends no passcode header when none is saved", async () => {
    stubStorage();
    const calls = stubFetch(json(200, {}));
    await postJson("/api/x", {});
    expect(calls[0]!.init.headers ?? {}).not.toHaveProperty("x-qp-passcode");
  });

  it("sends the saved passcode", async () => {
    stubStorage();
    setPasscode("open-sesame");
    const calls = stubFetch(json(200, {}));
    await postJson("/api/x", {});
    expect((calls[0]!.init.headers as Record<string, string>)["x-qp-passcode"]).toBe("open-sesame");
  });

  it("turns an error response into an ApiRequestError with the server's code and message", async () => {
    stubFetch(json(429, { error: { code: "rate_limited", message: "Too many requests." } }));
    await expect(postJson("/api/x", {})).rejects.toMatchObject({
      name: "ApiRequestError",
      code: "rate_limited",
      status: 429,
      message: "Too many requests.",
    });
  });

  it("falls back to a generic message when the error body is not the expected shape", async () => {
    stubFetch(new Response("<html>nope</html>", { status: 500 }));
    await expect(postForm("/api/x", new FormData())).rejects.toMatchObject({
      code: "http_error",
      status: 500,
      message: "The server answered 500.",
    });
  });

  it("asks for the passcode when the server answers 401", async () => {
    const window = new EventTarget();
    const rejected = vi.fn();
    window.addEventListener(PASSCODE_REJECTED_EVENT, rejected);
    vi.stubGlobal("window", window);
    stubFetch(json(401, { error: { code: "passcode_required", message: "Needs a passcode." } }));

    await expect(postJson("/api/x", {})).rejects.toMatchObject({ status: 401, code: "passcode_required" });
    expect(rejected).toHaveBeenCalledTimes(1);
  });

  it("does not ask for a passcode on other failures", async () => {
    const window = new EventTarget();
    const rejected = vi.fn();
    window.addEventListener(PASSCODE_REJECTED_EVENT, rejected);
    vi.stubGlobal("window", window);
    stubFetch(json(500, { error: { code: "internal", message: "nope" } }));
    await expect(postJson("/api/x", {})).rejects.toMatchObject({ status: 500 });
    expect(rejected).not.toHaveBeenCalled();
  });

  it("reports an unreachable server with status 0", async () => {
    stubFetch(unreachable);
    await expect(postJson("/api/x", {})).rejects.toMatchObject({ name: "ApiRequestError", code: "network", status: 0 });
  });

  it("says so when the browser is offline", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    stubFetch(unreachable);
    await expect(postJson("/api/x", {})).rejects.toThrow("offline");
  });

  it("lets a cancelled request surface as a cancellation, not a server failure", async () => {
    const controller = new AbortController();
    stubFetch(async () => {
      controller.abort();
      const error = new Error("The operation was aborted");
      error.name = "AbortError";
      throw error;
    });
    const call = postJson("/api/x", {}, controller.signal);
    await expect(call).rejects.toMatchObject({ name: "AbortError" });
    await expect(call).rejects.not.toMatchObject({ name: "ApiRequestError" });
  });
});

describe("ApiRequestError", () => {
  it("is an Error carrying a code and status", () => {
    const error = new ApiRequestError("boom", "rate_limited", 429);
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ name: "ApiRequestError", message: "boom", code: "rate_limited", status: 429 });
  });
});

describe("describeFailure", () => {
  const cases: [string, ApiRequestError, Service, string, boolean][] = [
    ["network", new ApiRequestError("The server could not be reached.", "network", 0), "grader", "Couldn't reach the server", true],
    ["401", new ApiRequestError("x", "passcode_required", 401), "grader", "A passcode is needed", true],
    ["rate limit", new ApiRequestError("Too many requests. Try again in 42 seconds.", "rate_limited", 429), "grader", "Too many requests", false],
    ["no key", new ApiRequestError("x", "grader_not_configured", 503), "grader", "No grader is configured", false],
    ["unreadable", new ApiRequestError("y", "grader_unreadable", 502), "grader", "No point could be verified", true],
    ["grader timeout", new ApiRequestError("x", "grader_timeout", 504), "grader", "The grader took too long", true],
    ["speech timeout", new ApiRequestError("x", "stt_timeout", 504), "speech", "Transcription took too long", true],
    ["busy", new ApiRequestError("x", "grader_busy", 503), "grader", "The service is busy", true],
    ["key rejected", new ApiRequestError("x", "stt_key_rejected", 503), "speech", "The key was rejected", false],
    ["speech not paid", new ApiRequestError("x", "stt_not_paid", 503), "speech", "Speech recognition isn't available", false],
    ["grader not paid", new ApiRequestError("x", "grader_not_paid", 503), "grader", "The grader isn't available", false],
    ["microphone", new ApiRequestError("Microphone access was blocked.", "microphone", 0), "speech", "The microphone didn't open", true],
    ["offline", new ApiRequestError("The browser is offline.", "offline", 0), "grader", "Couldn't reach the server", true],
    ["too large", new ApiRequestError("That audio clip is too large.", "too_large", 413), "speech", "Too large", false],
    ["unknown", new ApiRequestError("Something odd.", "who_knows", 500), "grader", "Something went wrong", true],
  ];

  it.each(
    cases.map(([name, error, service, title, retry]) => ({ name, error, service, title, retry })),
  )("a $name failure is titled \"$title\" (retry allowed: $retry)", ({ error, service, title, retry }) => {
    expect(describeFailure(error, service)).toMatchObject({ title, retry });
  });

  it("always passes the server's own message through", () => {
    const copy = describeFailure(new ApiRequestError("Too many requests. Try again in 42 seconds.", "rate_limited", 429), "grader");
    expect(copy.body).toContain("42 seconds");
  });

  it("explains why an unreadable grader result produces no report", () => {
    const copy = describeFailure(
      new ApiRequestError("None of the grader's points could be tied to a line.", "grader_unreadable", 502),
      "grader",
    );
    expect(copy.body).toContain("no report for this attempt");
  });
});

describe("browserSpeechIsWayOut", () => {
  it("is offered when sending the recording to the server again cannot help", () => {
    expect(browserSpeechIsWayOut(new ApiRequestError("x", "stt_not_paid", 503))).toBe(true);
    expect(browserSpeechIsWayOut(new ApiRequestError("x", "stt_key_rejected", 503))).toBe(true);
    expect(browserSpeechIsWayOut(new ApiRequestError("x", "rate_limited", 429))).toBe(true);
    expect(browserSpeechIsWayOut(new ApiRequestError("x", "too_large", 413))).toBe(true);
  });

  it("is not offered while a retry may work, nor when the microphone itself is the problem", () => {
    expect(browserSpeechIsWayOut(new ApiRequestError("x", "stt_busy", 503))).toBe(false);
    expect(browserSpeechIsWayOut(new ApiRequestError("x", "stt_timeout", 504))).toBe(false);
    expect(browserSpeechIsWayOut(new ApiRequestError("offline", "network", 0))).toBe(false);
    expect(browserSpeechIsWayOut(new ApiRequestError("Microphone access was blocked.", "microphone", 0))).toBe(false);
  });
});
