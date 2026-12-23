import { afterEach, describe, expect, it, vi } from "vitest";
import { transcribeClips, TranscriptionError } from "./stt";

const clip = (name: string) => new Blob([name], { type: "audio/wav" });

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Replaces fetch with one that answers from `replies` and records each request's form fields. */
function stubApi(...replies: Response[]) {
  const seen: { file: string; previousText: string | null; hotwords: string | null }[] = [];
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const form = init?.body as FormData;
    seen.push({
      file: (form.get("file") as File).name,
      previousText: (form.get("previousText") as string | null) ?? null,
      hotwords: (form.get("hotwords") as string | null) ?? null,
    });
    const reply = replies.shift();
    if (!reply) throw new Error("no reply scripted");
    return reply;
  });
  vi.stubGlobal("fetch", fetchMock);
  return { seen, fetchMock };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("transcribeClips", () => {
  it("sends the clips in order and joins their transcripts", async () => {
    const { seen } = stubApi(json(200, { text: "Okay so photosynthesis" }), json(200, { text: " happens in the chloroplasts." }));
    const text = await transcribeClips([clip("a"), clip("b")]);
    expect(text).toBe("Okay so photosynthesis happens in the chloroplasts.");
    expect(seen.map((s) => s.file)).toEqual(["clip-0.wav", "clip-1.wav"]);
  });

  it("gives each clip the text so far as context, and the hotwords every time", async () => {
    const { seen } = stubApi(json(200, { text: "first part" }), json(200, { text: "second part" }));
    await transcribeClips([clip("a"), clip("b")], { hotwords: ["chloroplast", "NADPH"] });
    expect(seen[0]).toEqual({ file: "clip-0.wav", previousText: null, hotwords: '["chloroplast","NADPH"]' });
    expect(seen[1]).toEqual({ file: "clip-1.wav", previousText: "first part", hotwords: '["chloroplast","NADPH"]' });
  });

  it("leaves out hotwords when there are none", async () => {
    const { seen } = stubApi(json(200, { text: "x" }));
    await transcribeClips([clip("a")]);
    expect(seen[0]!.hotwords).toBeNull();
  });

  it("reports progress after each clip", async () => {
    stubApi(json(200, { text: "a" }), json(200, { text: "b" }), json(200, { text: "c" }));
    const progress: [number, number][] = [];
    await transcribeClips([clip("a"), clip("b"), clip("c")], { onProgress: (done, total) => progress.push([done, total]) });
    expect(progress).toEqual([[1, 3], [2, 3], [3, 3]]);
  });

  it("treats a silent clip as no text rather than a failure", async () => {
    stubApi(json(200, { text: "" }), json(200, { text: "words" }));
    expect(await transcribeClips([clip("a"), clip("b")])).toBe("words");
  });

  it("sends the clips one at a time: nothing is sent before the previous clip is answered", async () => {
    let finishFirst: (response: Response) => void = () => undefined;
    const fetchMock = vi.fn((_input: unknown, _init?: RequestInit) => {
      if (fetchMock.mock.calls.length === 1) {
        return new Promise<Response>((resolve) => {
          finishFirst = resolve;
        });
      }
      return Promise.resolve(json(200, { text: "two" }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const progress: number[] = [];
    const run = transcribeClips([clip("a"), clip("b")], { onProgress: (done) => progress.push(done) });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(progress).toEqual([]);

    finishFirst(json(200, { text: "one" }));
    expect(await run).toBe("one two");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(progress).toEqual([1, 2]);
  });

  it("stops at the first failure and passes on the server's explanation", async () => {
    const { fetchMock } = stubApi(json(200, { text: "fine" }), json(502, { error: { code: "stt_failed", message: "The recording could not be transcribed." } }), json(200, { text: "never sent" }));
    const call = transcribeClips([clip("a"), clip("b"), clip("c")]);
    await expect(call).rejects.toMatchObject({ name: "TranscriptionError", code: "stt_failed", status: 502 });
    await expect(call).rejects.toThrow("The recording could not be transcribed.");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reports a rate limit with its wait time", async () => {
    stubApi(json(429, { error: { code: "rate_limited", message: "Too many requests. Try again in 42 seconds." } }));
    await expect(transcribeClips([clip("a")])).rejects.toMatchObject({ code: "rate_limited", status: 429 });
  });

  it("rejects a reply without a transcript", async () => {
    stubApi(json(200, { id: "1" }));
    await expect(transcribeClips([clip("a")])).rejects.toMatchObject({ code: "bad_response" });
  });

  it("accepts an aborted request through its signal", async () => {
    const fetchMock = vi.fn(async (_input: unknown, init?: RequestInit) => {
      init?.signal?.throwIfAborted();
      return json(200, { text: "x" });
    });
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    controller.abort();
    await expect(transcribeClips([clip("a")], { signal: controller.signal })).rejects.toThrow();
  });

  it("returns an empty string for no clips", async () => {
    expect(await transcribeClips([])).toBe("");
  });
});

describe("TranscriptionError", () => {
  it("is an Error carrying the server's code and status", () => {
    const error = new TranscriptionError("boom", "stt_failed", 502);
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ name: "TranscriptionError", message: "boom", code: "stt_failed", status: 502 });
  });
});
