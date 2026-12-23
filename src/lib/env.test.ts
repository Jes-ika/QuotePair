import { describe, expect, it } from "vitest";
import { readSettings } from "./env";

const KEY = { QP_LLM_API_KEY: "llm-key" };

describe("readSettings", () => {
  it("ignores unprefixed variables, so a key meant for another tool is never picked up", () => {
    // Coding-agent tooling exports names like LLM_API_KEY into the shell.
    // QuotePair only ever reads QP_* names.
    const s = readSettings({
      LLM_API_KEY: "someone-elses-key",
      LLM_BASE_URL: "https://elsewhere.test",
      LLM_MODEL: "mock",
      DEMO_PASSCODE: "x",
    });
    expect(s.llm).toBeNull();
    expect(s.stt).toBeNull();
    expect(s.mockModel).toBe(false);
    expect(s.passcode).toBeNull();
  });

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
    const { stt } = readSettings({ ...KEY, QP_STT_API_KEY: "stt-key", QP_STT_PROVIDER: "openai", QP_STT_BASE_URL: "https://api.groq.com/openai/v1/" });
    expect(stt).toMatchObject({
      apiKey: "stt-key",
      baseUrl: "https://api.groq.com/openai/v1",
      model: "whisper-large-v3",
      maxChunkSeconds: null, // no per-clip duration limit to cut around
    });
  });

  it("can force the browser's own recognizer even when a key exists", () => {
    expect(readSettings({ ...KEY, QP_STT_PROVIDER: "browser" }).stt).toBeNull();
    expect(readSettings({ ...KEY, QP_STT_PROVIDER: "Browser " }).stt).toBeNull();
  });

  it("lets a model name override the default and trims the base URL", () => {
    const s = readSettings({ ...KEY, QP_LLM_MODEL: "glm-5.3-flashx", QP_LLM_BASE_URL: "https://api.z.ai/api/coding/paas/v4/", QP_LLM_REASONING_EFFORT: "max", QP_LLM_TIMEOUT_SECONDS: "90" });
    expect(s.llm).toMatchObject({ model: "glm-5.3-flashx", baseUrl: "https://api.z.ai/api/coding/paas/v4", reasoningEffort: "max", timeoutMs: 90_000 });
  });

  it("falls back to low effort for an unknown effort", () => {
    expect(readSettings({ ...KEY, QP_LLM_REASONING_EFFORT: "ultra" }).llm?.reasoningEffort).toBe("low");
  });

  it("selects the mock grader by model name", () => {
    expect(readSettings({ ...KEY, QP_LLM_MODEL: "mock" }).mockModel).toBe(true);
    expect(readSettings({ ...KEY, QP_LLM_MODEL: "Mock" }).mockModel).toBe(true);
    expect(readSettings({ ...KEY, QP_LLM_MODEL: "glm-5.3-flash" }).mockModel).toBe(false);
  });

  it("reads rate limits and falls back on nonsense values", () => {
    const s = readSettings({ QP_RATE_LIMIT_ANALYZE: "5", QP_RATE_LIMIT_TRANSCRIBE: "60", QP_RATE_LIMIT_WINDOW_MIN: "3" });
    expect(s.limits).toEqual({
      analyze: { limit: 5, windowMs: 180_000 },
      transcribe: { limit: 60, windowMs: 180_000 },
    });
    expect(readSettings({ QP_RATE_LIMIT_ANALYZE: "lots" }).limits.analyze.limit).toBe(12);
  });

  it("reads an optional passcode, treating blank as none", () => {
    expect(readSettings({ QP_DEMO_PASSCODE: " let-me-in " }).passcode).toBe("let-me-in");
    expect(readSettings({ QP_DEMO_PASSCODE: "   " }).passcode).toBeNull();
  });
});
