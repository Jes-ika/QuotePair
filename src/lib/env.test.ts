import { describe, expect, it } from "vitest";
import { readSettings } from "./env";

const KEY = { LLM_API_KEY: "llm-key" };

describe("readSettings", () => {
  it("with nothing configured there is no grader and no speech service", () => {
    const s = readSettings({});
    expect(s.llm).toBeNull();
    expect(s.stt).toBeNull();
    expect(s.mockModel).toBe(false);
    expect(s.passcode).toBeNull();
    expect(s.limits).toEqual({
      analyze: { limit: 12, windowMs: 600_000 },
      transcribe: { limit: 40, windowMs: 600_000 },
    });
  });

  it("with a GLM key it grades with glm-5.3-flash at low reasoning effort", () => {
    const s = readSettings(KEY);
    expect(s.llm).toEqual({
      baseUrl: "https://api.z.ai/api/paas/v4",
      apiKey: "llm-key",
      model: "glm-5.3-flash",
      reasoningEffort: "low",
      timeoutMs: 60_000,
    });
  });

  it("uses the same key for speech by default, cut to glm-asr's 30-second limit", () => {
    const { stt } = readSettings(KEY);
    expect(stt).toMatchObject({
      baseUrl: "https://api.z.ai/api/paas/v4",
      apiKey: "llm-key",
      model: "glm-asr-2512",
      maxChunkSeconds: 25,
    });
  });

  it("honours an explicit speech key and provider", () => {
    const { stt } = readSettings({ ...KEY, STT_API_KEY: "stt-key", STT_PROVIDER: "openai", STT_BASE_URL: "https://api.groq.com/openai/v1/" });
    expect(stt).toMatchObject({
      apiKey: "stt-key",
      baseUrl: "https://api.groq.com/openai/v1",
      model: "whisper-large-v3",
      maxChunkSeconds: null, // no per-clip duration limit to cut around
    });
  });

  it("can force the browser's own recognizer even when a key exists", () => {
    expect(readSettings({ ...KEY, STT_PROVIDER: "browser" }).stt).toBeNull();
    expect(readSettings({ ...KEY, STT_PROVIDER: "Browser " }).stt).toBeNull();
  });

  it("lets a model name override the default and trims the base URL", () => {
    const s = readSettings({ ...KEY, LLM_MODEL: "glm-5.3-flashx", LLM_BASE_URL: "https://api.z.ai/api/coding/paas/v4/", LLM_REASONING_EFFORT: "max", LLM_TIMEOUT_SECONDS: "90" });
    expect(s.llm).toMatchObject({ model: "glm-5.3-flashx", baseUrl: "https://api.z.ai/api/coding/paas/v4", reasoningEffort: "max", timeoutMs: 90_000 });
  });

  it("falls back to low effort for an unknown effort", () => {
    expect(readSettings({ ...KEY, LLM_REASONING_EFFORT: "ultra" }).llm?.reasoningEffort).toBe("low");
  });

  it("selects the mock grader by model name", () => {
    expect(readSettings({ ...KEY, LLM_MODEL: "mock" }).mockModel).toBe(true);
    expect(readSettings({ ...KEY, LLM_MODEL: "Mock" }).mockModel).toBe(true);
    expect(readSettings({ ...KEY, LLM_MODEL: "glm-5.3-flash" }).mockModel).toBe(false);
  });

  it("reads rate limits and falls back on nonsense values", () => {
    const s = readSettings({ RATE_LIMIT_ANALYZE: "5", RATE_LIMIT_TRANSCRIBE: "60", RATE_LIMIT_WINDOW_MIN: "3" });
    expect(s.limits).toEqual({
      analyze: { limit: 5, windowMs: 180_000 },
      transcribe: { limit: 60, windowMs: 180_000 },
    });
    expect(readSettings({ RATE_LIMIT_ANALYZE: "lots" }).limits.analyze.limit).toBe(12);
  });

  it("reads an optional passcode, treating blank as none", () => {
    expect(readSettings({ DEMO_PASSCODE: " let-me-in " }).passcode).toBe("let-me-in");
    expect(readSettings({ DEMO_PASSCODE: "   " }).passcode).toBeNull();
  });
});
