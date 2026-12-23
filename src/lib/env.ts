import type { HttpModelConfig } from "./llm";
import { intEnv } from "./ratelimit";
import type { SttUpstreamConfig } from "./stt-upstream";

/**
 * Everything configurable, read from environment variables on the server.
 * Pure: takes a record, so it can be tested, and never touches `process.env`
 * at import time.
 */

export type Env = Record<string, string | undefined>;

export interface WindowLimit {
  limit: number;
  windowMs: number;
}

export interface Settings {
  /** The real grader, when a key is configured. */
  llm: HttpModelConfig | null;
  /** True when QP_LLM_MODEL=mock: the keyword stand-in used for demos and tests. */
  mockModel: boolean;
  /** Server speech-to-text, when a key is configured. Null means the browser's own recognizer is used. */
  stt: (SttUpstreamConfig & { maxChunkSeconds: number | null }) | null;
  limits: { analyze: WindowLimit; transcribe: WindowLimit };
  /** When set, API routes require this in the `x-qp-passcode` header. */
  passcode: string | null;
}

/** glm-asr accepts at most 30 seconds of audio per request; recordings are cut below that. */
const GLM_ASR_MAX_CHUNK_SECONDS = 25;

const trimTrailingSlashes = (url: string): string => url.replace(/\/+$/, "");

const effort = (value: string | undefined): HttpModelConfig["reasoningEffort"] => {
  const v = value?.trim().toLowerCase();
  return v === "high" || v === "max" ? v : "low";
};

export function readSettings(env: Env): Settings {
  const windowMs = intEnv(env.QP_RATE_LIMIT_WINDOW_MIN, 10) * 60_000;

  const llmKey = env.QP_LLM_API_KEY?.trim();
  const model = env.QP_LLM_MODEL?.trim() || "glm-5.3-flash";
  const llm: HttpModelConfig | null = llmKey
    ? {
        baseUrl: trimTrailingSlashes(env.QP_LLM_BASE_URL || "https://api.z.ai/api/paas/v4"),
        apiKey: llmKey,
        model,
        reasoningEffort: effort(env.QP_LLM_REASONING_EFFORT),
        timeoutMs: intEnv(env.QP_LLM_TIMEOUT_SECONDS, 60) * 1000,
      }
    : null;

  // The GLM key is account-wide, so by default the same key is tried for speech.
  const sttKey = env.QP_STT_API_KEY?.trim() || llmKey;
  const sttProvider = (env.QP_STT_PROVIDER || "glm").trim().toLowerCase();
  const stt =
    sttKey && sttProvider !== "browser"
      ? {
          baseUrl: trimTrailingSlashes(env.QP_STT_BASE_URL || "https://api.z.ai/api/paas/v4"),
          apiKey: sttKey,
          model: env.QP_STT_MODEL?.trim() || (sttProvider === "glm" ? "glm-asr-2512" : "whisper-large-v3"),
          timeoutMs: intEnv(env.QP_STT_TIMEOUT_SECONDS, 45) * 1000,
          maxChunkSeconds: sttProvider === "glm" ? GLM_ASR_MAX_CHUNK_SECONDS : null,
        }
      : null;

  return {
    llm,
    mockModel: model.toLowerCase() === "mock",
    stt,
    limits: {
      analyze: { limit: intEnv(env.QP_RATE_LIMIT_ANALYZE, 12), windowMs },
      transcribe: { limit: intEnv(env.QP_RATE_LIMIT_TRANSCRIBE, 40), windowMs },
    },
    passcode: env.QP_DEMO_PASSCODE?.trim() || null,
  };
}
