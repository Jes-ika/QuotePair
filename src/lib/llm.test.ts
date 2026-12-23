import { describe, expect, it, vi, type Mock } from "vitest";
import { HttpChatModel, ModelError } from "./llm";
import type { ChatMessage } from "./types";

const cfg = {
  baseUrl: "https://example.test/v4/",
  apiKey: "secret-key",
  model: "glm-5.3-flash",
  reasoningEffort: "low" as const,
  timeoutMs: 5000,
};

const MESSAGES: ChatMessage[] = [
  { role: "system", content: "sys" },
  { role: "user", content: "hi" },
];

const ok = (content: string, usage = { prompt_tokens: 11, completion_tokens: 7 }) =>
  new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content } }], usage }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

const fail = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A fetch stand-in that answers each call from `replies`, and records what was sent. */
function stubFetch(...replies: Response[]) {
  const sent: { url: string; init: RequestInit }[] = [];
  const fn = vi.fn(async (input: string | URL | Request, init: RequestInit) => {
    sent.push({ url: String(input), init });
    const reply = replies.shift();
    if (!reply) throw new Error("no reply scripted");
    return reply;
  });
  return { fetch: fn as unknown as typeof fetch, sent };
}

/** A wait that returns at once, so no test sits out a retry pause. */
const instantWait = (): Mock<(ms: number) => Promise<void>> => vi.fn<(ms: number) => Promise<void>>(async () => {});

const bodyOf = (init: RequestInit) => JSON.parse(String(init.body)) as Record<string, unknown>;

describe("HttpChatModel.complete", () => {
  it("posts to the chat endpoint with bearer auth and the documented GLM parameters", async () => {
    const { fetch, sent } = stubFetch(ok('{"verdicts":[]}'));
    const model = new HttpChatModel(cfg, fetch);
    await model.complete(MESSAGES, { json: true, maxTokens: 1500 });

    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe("https://example.test/v4/chat/completions");
    expect(sent[0]!.init.method).toBe("POST");
    expect((sent[0]!.init.headers as Record<string, string>).Authorization).toBe("Bearer secret-key");
    expect(bodyOf(sent[0]!.init)).toEqual({
      model: "glm-5.3-flash",
      messages: MESSAGES,
      temperature: 0.2,
      max_tokens: 1500,
      reasoning_effort: "low",
      response_format: { type: "json_object" },
    });
  });

  it("returns the reply text and the token usage", async () => {
    const { fetch } = stubFetch(ok("hello"));
    expect(await new HttpChatModel(cfg, fetch).complete(MESSAGES, { json: true })).toEqual({
      text: "hello",
      promptTokens: 11,
      completionTokens: 7,
    });
  });

  it("asks for plain text when json is not requested", async () => {
    const { fetch, sent } = stubFetch(ok("hello"));
    await new HttpChatModel(cfg, fetch).complete(MESSAGES);
    expect(bodyOf(sent[0]!.init).response_format).toBeUndefined();
    expect(bodyOf(sent[0]!.init).max_tokens).toBe(2000);
  });

  it("leaves out reasoning_effort when none is configured", async () => {
    const { fetch, sent } = stubFetch(ok("hello"));
    await new HttpChatModel({ baseUrl: cfg.baseUrl, apiKey: "k", model: "m" }, fetch).complete(MESSAGES);
    expect(bodyOf(sent[0]!.init).reasoning_effort).toBeUndefined();
  });

  it("reports a provider refusal with its status and message", async () => {
    // The shape z.ai sends (seen live: code 1113 for a key without credit).
    const zai = stubFetch(
      fail(429, { error: { code: "1302", message: "rate limited" } }),
      fail(429, { error: { code: "1302", message: "rate limited" } }),
      fail(429, { error: { code: "1302", message: "rate limited" } }),
    );
    const call = new HttpChatModel(cfg, zai.fetch, instantWait()).complete(MESSAGES, { json: true });
    await expect(call).rejects.toMatchObject({ name: "ModelError", kind: "http", status: 429 });
    await expect(call).rejects.toThrow(/HTTP 429: rate limited/);

    // Flatter shape used by other OpenAI-compatible providers.
    const flat = stubFetch(fail(400, { message: "slow down" }));
    await expect(new HttpChatModel(cfg, flat.fetch).complete(MESSAGES, { json: true })).rejects.toThrow(
      /HTTP 400: slow down/,
    );
  });

  it("copes with a refusal that is not JSON", async () => {
    const gateway = () => new Response("<html>bad gateway</html>", { status: 502 });
    const { fetch, sent } = stubFetch(gateway(), gateway(), gateway());
    await expect(new HttpChatModel(cfg, fetch, instantWait()).complete(MESSAGES, { json: true })).rejects.toMatchObject({
      kind: "http",
      status: 502,
    });
    expect(sent).toHaveLength(3);
  });

  describe("when the provider puts a request on hold", () => {
    const limited = () => fail(429, { error: { code: "1302", message: "Rate limit reached for requests" } });
    const noCredit = () => fail(429, { error: { code: "1113", message: "Insufficient balance or no resource package. Please recharge." } });

    it("waits and tries again", async () => {
      const { fetch, sent } = stubFetch(limited(), ok("second"));
      const wait = instantWait();
      expect((await new HttpChatModel(cfg, fetch, wait).complete(MESSAGES, { json: true })).text).toBe("second");
      expect(sent).toHaveLength(2);
      expect(wait.mock.calls.map((call) => call[0])).toEqual([1200]);
    });

    it("also tries again after a gateway error", async () => {
      const { fetch, sent } = stubFetch(fail(503, { message: "upstream unavailable" }), ok("back"));
      expect((await new HttpChatModel(cfg, fetch, instantWait()).complete(MESSAGES)).text).toBe("back");
      expect(sent).toHaveLength(2);
    });

    it("gives up after two waits and reports the refusal", async () => {
      const { fetch, sent } = stubFetch(limited(), limited(), limited());
      const wait = instantWait();
      await expect(new HttpChatModel(cfg, fetch, wait).complete(MESSAGES)).rejects.toMatchObject({ kind: "http", status: 429 });
      expect(sent).toHaveLength(3);
      expect(wait.mock.calls.map((call) => call[0])).toEqual([1200, 3000]);
    });

    it("never waits on a key without model credit, which time will not fix", async () => {
      const { fetch, sent } = stubFetch(noCredit(), ok("never reached"));
      const wait = instantWait();
      await expect(new HttpChatModel(cfg, fetch, wait).complete(MESSAGES)).rejects.toMatchObject({
        kind: "not_paid",
        status: 429,
      });
      expect(sent).toHaveLength(1);
      expect(wait).not.toHaveBeenCalled();
    });

    it("does not wait past its own timeout", async () => {
      const { fetch, sent } = stubFetch(limited(), limited(), ok("too late"));
      const wait = instantWait();
      // 2000 ms in all: room for the first pause, not for the second.
      await expect(new HttpChatModel({ ...cfg, timeoutMs: 2000 }, fetch, wait).complete(MESSAGES)).rejects.toMatchObject({
        status: 429,
      });
      expect(sent).toHaveLength(2);
      expect(wait.mock.calls.map((call) => call[0])).toEqual([1200]);
    });
  });

  it("tries again without JSON mode when the model does not offer it, and remembers", async () => {
    const { fetch, sent } = stubFetch(
      fail(400, { error: { code: "1214", message: "response_format is not supported by this model" } }),
      ok("first"),
      ok("second"),
    );
    const model = new HttpChatModel(cfg, fetch);

    expect((await model.complete(MESSAGES, { json: true })).text).toBe("first");
    expect(sent).toHaveLength(2);
    expect(bodyOf(sent[0]!.init).response_format).toEqual({ type: "json_object" });
    expect(bodyOf(sent[1]!.init).response_format).toBeUndefined();

    await model.complete(MESSAGES, { json: true });
    expect(sent).toHaveLength(3); // no wasted first attempt this time
    expect(bodyOf(sent[2]!.init).response_format).toBeUndefined();
  });

  it("does not retry other 400s", async () => {
    const { fetch, sent } = stubFetch(fail(400, { message: "messages: invalid role" }));
    await expect(new HttpChatModel(cfg, fetch).complete(MESSAGES, { json: true })).rejects.toMatchObject({ status: 400 });
    expect(sent).toHaveLength(1);
  });

  it("reports a timeout as a timeout", async () => {
    const fetchImpl = vi.fn(async () => {
      const error = new Error("The operation was aborted due to timeout");
      error.name = "TimeoutError";
      throw error;
    }) as unknown as typeof fetch;
    await expect(new HttpChatModel(cfg, fetchImpl).complete(MESSAGES, { json: true })).rejects.toMatchObject({
      name: "ModelError",
      kind: "timeout",
    });
  });

  it("reports an unreachable provider as a network failure", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(new HttpChatModel(cfg, fetchImpl).complete(MESSAGES, { json: true })).rejects.toMatchObject({
      kind: "network",
    });
  });

  it("reports an empty reply as empty", async () => {
    const { fetch } = stubFetch(ok("   "));
    await expect(new HttpChatModel(cfg, fetch).complete(MESSAGES, { json: true })).rejects.toMatchObject({ kind: "empty" });
  });

  it("tolerates a missing usage block", async () => {
    const { fetch } = stubFetch(new Response(JSON.stringify({ choices: [{ message: { content: "x" } }] }), { status: 200 }));
    expect(await new HttpChatModel(cfg, fetch).complete(MESSAGES, { json: true })).toEqual({
      text: "x",
      promptTokens: undefined,
      completionTokens: undefined,
    });
  });

  it("names itself after the model", () => {
    expect(new HttpChatModel(cfg).name).toBe("glm-5.3-flash");
  });
});

describe("ModelError", () => {
  it("is an Error with a kind and optional status", () => {
    const error = new ModelError("boom", "http", 500);
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ name: "ModelError", message: "boom", kind: "http", status: 500 });
    expect(new ModelError("boom", "timeout").status).toBeUndefined();
  });
});
