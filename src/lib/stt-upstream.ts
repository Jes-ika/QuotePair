/**
 * Sends one audio clip to a speech-to-text endpoint behind an
 * OpenAI-compatible `/audio/transcriptions` route (GLM-ASR on z.ai by default).
 */

export interface SttUpstreamConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Request timeout in milliseconds. Default 45 000. */
  timeoutMs?: number;
}

export interface TranscribeRequest {
  audio: Blob;
  filename: string;
  /** The transcript of the clip before this one, for continuity. */
  previousText?: string | null;
  /** Domain words to bias the recognizer towards, taken from the notes. */
  hotwords?: string[];
}

export type SttFailure = "http" | "timeout" | "network" | "empty" | "too_large" | "not_paid";

export class SttError extends Error {
  constructor(
    message: string,
    readonly kind: SttFailure,
    /** HTTP status returned by the provider, for `http` failures. */
    readonly status?: number,
  ) {
    super(message);
    this.name = "SttError";
  }
}

type ProviderBody = { code?: unknown; message?: unknown; error?: { code?: unknown; message?: unknown } } | null;

const providerMessage = (json: unknown): string => {
  const body = json as ProviderBody;
  const message = body?.error?.message ?? body?.message;
  return typeof message === "string" ? message.trim().slice(0, 300) : "";
};

const providerCode = (json: unknown): string => {
  const body = json as ProviderBody;
  const code = body?.error?.code ?? body?.code;
  return typeof code === "string" || typeof code === "number" ? String(code) : "";
};

/**
 * z.ai answers 429 both for "slow down" and for "this key has no speech
 * credit" (code 1113). Only the first is worth retrying, so the two are told
 * apart here.
 */
const refusesForCredit = (status: number, json: unknown): boolean =>
  status === 429 && (providerCode(json) === "1113" || /insufficient balance|no resource package/i.test(providerMessage(json)));

function buildForm(cfg: SttUpstreamConfig, req: TranscribeRequest, withHotwords: boolean): FormData {
  const form = new FormData();
  form.append("model", cfg.model);
  form.append("file", req.audio, req.filename);
  if (req.previousText) form.append("prompt", req.previousText.slice(0, 4000));
  // The multipart encoding of an array field is not documented by every
  // provider, so hotwords are sent as repeated fields and retried without on
  // refusal. This retry path is covered by tests but has not been exercised
  // against the live GLM-ASR API (speech credit is not part of the Coding Plan).
  if (withHotwords) for (const word of req.hotwords ?? []) form.append("hotwords", word);
  return form;
}

/** Transcribe one clip. Returns the text. */
export async function transcribeUpstream(
  cfg: SttUpstreamConfig,
  req: TranscribeRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const withHotwords = (req.hotwords?.length ?? 0) > 0;
  let upstream = await post(cfg, buildForm(cfg, req, withHotwords), fetchImpl);
  if (!upstream.ok && withHotwords && upstream.status === 400 && /hotword/i.test(providerMessage(upstream.json))) {
    upstream = await post(cfg, buildForm(cfg, req, false), fetchImpl);
  }

  if (!upstream.ok) {
    const kind: SttFailure = refusesForCredit(upstream.status, upstream.json)
      ? "not_paid"
      : upstream.status === 413
        ? "too_large"
        : "http";
    const detail = providerMessage(upstream.json);
    throw new SttError(
      `The speech service returned HTTP ${upstream.status}${detail ? `: ${detail}` : ""}`,
      kind,
      upstream.status,
    );
  }

  const text = (upstream.json as { text?: unknown } | null)?.text;
  if (typeof text !== "string") {
    throw new SttError("The speech service returned no transcript.", "empty");
  }
  // A clip of silence transcribes to nothing; that is a result, not a failure.
  return text.trim();
}

async function post(
  cfg: SttUpstreamConfig,
  body: FormData,
  fetchImpl: typeof fetch,
): Promise<{ ok: boolean; status: number; json: unknown }> {
  let res: Response;
  try {
    res = await fetchImpl(`${cfg.baseUrl.replace(/\/+$/, "")}/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.apiKey}` },
      body,
      signal: AbortSignal.timeout(cfg.timeoutMs ?? 45_000),
      cache: "no-store",
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    throw new SttError(
      timedOut ? "The speech service took too long to answer." : "Could not reach the speech service.",
      timedOut ? "timeout" : "network",
    );
  }
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON: the status alone decides what we tell the caller
  }
  return { ok: res.ok, status: res.status, json };
}
