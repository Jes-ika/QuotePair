import { describe, expect, it, vi } from "vitest";
import { SttError, transcribeUpstream } from "./stt-upstream";

const cfg = { baseUrl: "https://example.test/v4/", apiKey: "secret-key", model: "glm-asr-2512", timeoutMs: 5000 };
const AUDIO = new Blob([new Uint8Array([1, 2, 3])], { type: "audio/wav" });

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

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const fields = (init: RequestInit) => {
  const form = init.body as FormData;
  const all = (name: string) => form.getAll(name);
  return {
    model: String(form.get("model")),
    file: form.get("file") as File,
    prompt: form.get("prompt"),
    hotwords: all("hotwords").map(String),
  };
};

describe("transcribeUpstream", () => {
  it("posts the clip as multipart to the transcriptions endpoint with bearer auth", async () => {
    const { fetch, sent } = stubFetch(json(200, { id: "1", model: "glm-asr-2512", text: " hello there " }));
    const text = await transcribeUpstream(
      cfg,
      { audio: AUDIO, filename: "chunk-0.wav", previousText: "earlier words", hotwords: ["chloroplast", "stroma"] },
      fetch,
    );

    expect(text).toBe("hello there");
    expect(sent[0]!.url).toBe("https://example.test/v4/audio/transcriptions");
    expect(sent[0]!.init.method).toBe("POST");
    expect((sent[0]!.init.headers as Record<string, string>).Authorization).toBe("Bearer secret-key");
    expect(sent[0]!.init.headers).not.toHaveProperty("Content-Type"); // the browser sets it with the boundary
  });

  it("sends the model, the audio, the previous text and the hotwords", async () => {
    const { fetch, sent } = stubFetch(json(200, { text: "x" }));
    await transcribeUpstream(cfg, { audio: AUDIO, filename: "chunk-0.wav", previousText: "earlier words", hotwords: ["chloroplast", "stroma"] }, fetch);
    const f = fields(sent[0]!.init);
    expect(f.model).toBe("glm-asr-2512");
    expect(f.file.name).toBe("chunk-0.wav");
    expect(f.file.type).toBe("audio/wav");
    expect(f.prompt).toBe("earlier words");
    expect(f.hotwords).toEqual(["chloroplast", "stroma"]);
  });

  it("leaves out prompt and hotwords when there are none", async () => {
    const { fetch, sent } = stubFetch(json(200, { text: "x" }));
    await transcribeUpstream(cfg, { audio: AUDIO, filename: "c.wav" }, fetch);
    const f = fields(sent[0]!.init);
    expect(f.prompt).toBeNull();
    expect(f.hotwords).toEqual([]);
  });

  it("caps the previous text at 4000 characters", async () => {
    const { fetch, sent } = stubFetch(json(200, { text: "x" }));
    await transcribeUpstream(cfg, { audio: AUDIO, filename: "c.wav", previousText: "w".repeat(5000) }, fetch);
    expect(String(fields(sent[0]!.init).prompt)).toHaveLength(4000);
  });

  it("tries again without hotwords when the provider refuses them", async () => {
    const { fetch, sent } = stubFetch(json(400, { code: 1214, message: "hotwords: unsupported field" }), json(200, { text: "ok" }));
    const text = await transcribeUpstream(cfg, { audio: AUDIO, filename: "c.wav", hotwords: ["chloroplast"] }, fetch);
    expect(text).toBe("ok");
    expect(sent).toHaveLength(2);
    expect(fields(sent[1]!.init).hotwords).toEqual([]);
  });

  it("returns an empty string for silence", async () => {
    const { fetch } = stubFetch(json(200, { text: "   " }));
    expect(await transcribeUpstream(cfg, { audio: AUDIO, filename: "c.wav" }, fetch)).toBe("");
  });

  it("reports a refusal with its status, and a too-large clip specifically", async () => {
    await expect(
      transcribeUpstream(cfg, { audio: AUDIO, filename: "c.wav" }, stubFetch(json(401, { message: "invalid key" })).fetch),
    ).rejects.toMatchObject({ name: "SttError", kind: "http", status: 401 });
    await expect(
      transcribeUpstream(cfg, { audio: AUDIO, filename: "c.wav" }, stubFetch(json(413, { message: "file too large" })).fetch),
    ).rejects.toMatchObject({ kind: "too_large", status: 413 });
  });

  it("tells a key without speech credit apart from a service that is only busy", async () => {
    // The body z.ai sends for GLM-ASR on a Coding Plan key.
    const noCredit = {
      error: { code: "1113", message: "Insufficient balance or no resource package. Please recharge." },
    };
    await expect(
      transcribeUpstream(cfg, { audio: AUDIO, filename: "c.wav" }, stubFetch(json(429, noCredit)).fetch),
    ).rejects.toMatchObject({ kind: "not_paid", status: 429, message: expect.stringContaining("Insufficient balance") });

    // A real rate limit is the same status, and is worth retrying.
    await expect(
      transcribeUpstream(cfg, { audio: AUDIO, filename: "c.wav" }, stubFetch(json(429, { error: { code: "1302", message: "slow down" } })).fetch),
    ).rejects.toMatchObject({ kind: "http", status: 429 });

    // The wording alone counts when the provider sends no code.
    await expect(
      transcribeUpstream(cfg, { audio: AUDIO, filename: "c.wav" }, stubFetch(json(429, { message: "No resource package" })).fetch),
    ).rejects.toMatchObject({ kind: "not_paid" });

    // On any other status it is an ordinary refusal.
    await expect(
      transcribeUpstream(cfg, { audio: AUDIO, filename: "c.wav" }, stubFetch(json(403, noCredit)).fetch),
    ).rejects.toMatchObject({ kind: "http", status: 403 });
  });

  it("does not retry a 400 that is not about hotwords", async () => {
    const { fetch, sent } = stubFetch(json(400, { message: "audio duration exceeds 30 seconds" }));
    await expect(transcribeUpstream(cfg, { audio: AUDIO, filename: "c.wav", hotwords: ["x"] }, fetch)).rejects.toMatchObject({ status: 400 });
    expect(sent).toHaveLength(1);
  });

  it("fails when the reply has no transcript field", async () => {
    const { fetch } = stubFetch(json(200, { id: "1" }));
    await expect(transcribeUpstream(cfg, { audio: AUDIO, filename: "c.wav" }, fetch)).rejects.toMatchObject({ kind: "empty" });
  });

  it("reports timeouts and unreachable services", async () => {
    const timeout = vi.fn(async () => {
      const error = new Error("aborted");
      error.name = "TimeoutError";
      throw error;
    }) as unknown as typeof fetch;
    await expect(transcribeUpstream(cfg, { audio: AUDIO, filename: "c.wav" }, timeout)).rejects.toMatchObject({ kind: "timeout" });

    const down = vi.fn(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(transcribeUpstream(cfg, { audio: AUDIO, filename: "c.wav" }, down)).rejects.toMatchObject({ kind: "network" });
  });
});

describe("SttError", () => {
  it("is an Error with a kind and optional status", () => {
    const error = new SttError("boom", "http", 500);
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ name: "SttError", kind: "http", status: 500 });
  });
});
