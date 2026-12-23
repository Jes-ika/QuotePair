import type { ChatMessage, ChatModel, ChatTurn } from "./types";

/**
 * A chat model behind an OpenAI-compatible `/chat/completions` endpoint
 * (GLM on z.ai by default). No SDK: one fetch, so there is nothing here that
 * cannot be read in a minute and explained to a judge.
 */

export interface HttpModelConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** How long the model thinks before answering. GLM 5.3 Flash accepts "low", "high" or "max". */
  reasoningEffort?: "low" | "high" | "max";
  /** Request timeout in milliseconds. Default 60 000. */
  timeoutMs?: number;
}

export type ModelFailure = "http" | "timeout" | "network" | "empty" | "not_paid";

export class ModelError extends Error {
  constructor(
    message: string,
    readonly kind: ModelFailure,
    /** HTTP status returned by the provider, for `http` failures. */
    readonly status?: number,
  ) {
    super(message);
    this.name = "ModelError";
  }
}

interface Upstream {
  ok: boolean;
  status: number;
  json: unknown;
}

/** Waits before a failed request is tried again. Injectable, so tests never really wait. */
export type Wait = (ms: number) => Promise<void>;

const waitReally: Wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Pauses before the second and third attempts at a request the provider put on
 * hold. The Coding Plan refused the third call in a quick run of small ones
 * with "1302 Rate limit reached for requests", so two students pressing
 * "Check" in the same second must not be shown an error.
 */
const HOLD_WAITS_MS = [1200, 3000];

/** z.ai wraps failures as {"error":{"code","message"}}; other providers put them at the top level. */
const providerMessage = (json: unknown): string => {
  const body = json as { message?: unknown; error?: { message?: unknown } } | null;
  const message = body?.error?.message ?? body?.message;
  return typeof message === "string" ? message.trim().slice(0, 300) : "";
};

const providerCode = (json: unknown): string => {
  const body = json as { code?: unknown; error?: { code?: unknown } } | null;
  const code = body?.error?.code ?? body?.code;
  return typeof code === "string" || typeof code === "number" ? String(code) : "";
};

/** True when the provider refused the request because of JSON mode itself. */
const rejectsJsonMode = (upstream: Upstream): boolean =>
  upstream.status === 400 && /response_format|json/i.test(providerMessage(upstream.json));

/** z.ai answers 429 both for "slow down" and for "this key has no credit" (code 1113). Only the first passes with time. */
const hasNoCredit = (upstream: Upstream): boolean =>
  upstream.status === 429 && (providerCode(upstream.json) === "1113" || /insufficient balance|no resource package/i.test(providerMessage(upstream.json)));

/** A failure that is about timing, not about this request: worth another attempt. */
const worthRetry = (upstream: Upstream): boolean =>
  (upstream.status === 429 && !hasNoCredit(upstream)) || upstream.status === 502 || upstream.status === 503;

export class HttpChatModel implements ChatModel {
  readonly name: string;
  /** Switched off permanently once the provider says this model has no JSON mode. */
  private jsonMode = true;

  constructor(
    private readonly cfg: HttpModelConfig,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly wait: Wait = waitReally,
  ) {
    this.name = cfg.model;
  }

  async complete(
    messages: ChatMessage[],
    opts: { json?: boolean; maxTokens?: number } = {},
  ): Promise<ChatTurn> {
    const body: Record<string, unknown> = {
      model: this.cfg.model,
      messages,
      temperature: 0.2,
      max_tokens: opts.maxTokens ?? 2000,
    };
    if (this.cfg.reasoningEffort) body.reasoning_effort = this.cfg.reasoningEffort;
    if (opts.json && this.jsonMode) body.response_format = { type: "json_object" };

    // Every attempt, waits included, has to fit inside the one timeout.
    const deadline = Date.now() + (this.cfg.timeoutMs ?? 60_000);
    let upstream = await this.post(body, deadline);
    if (!upstream.ok && opts.json && this.jsonMode && rejectsJsonMode(upstream)) {
      delete body.response_format;
      this.jsonMode = false;
      upstream = await this.post(body, deadline);
    }
    for (let attempt = 0; !upstream.ok && worthRetry(upstream) && attempt < HOLD_WAITS_MS.length; attempt += 1) {
      const pause = HOLD_WAITS_MS[attempt]!;
      if (Date.now() + pause >= deadline) break;
      await this.wait(pause);
      upstream = await this.post(body, deadline);
    }

    if (!upstream.ok) {
      const detail = providerMessage(upstream.json);
      throw new ModelError(
        `The model provider returned HTTP ${upstream.status}${detail ? `: ${detail}` : ""}`,
        hasNoCredit(upstream) ? "not_paid" : "http",
        upstream.status,
      );
    }

    const content = (upstream.json as { choices?: { message?: { content?: unknown } }[] } | null)?.choices?.[0]
      ?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new ModelError("The model returned no text.", "empty");
    }
    const usage = (upstream.json as { usage?: { prompt_tokens?: unknown; completion_tokens?: unknown } } | null)?.usage;
    return {
      text: content,
      promptTokens: count(usage?.prompt_tokens),
      completionTokens: count(usage?.completion_tokens),
    };
  }

  private async post(body: unknown, deadline: number): Promise<Upstream> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.cfg.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.cfg.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
        cache: "no-store",
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      throw new ModelError(
        timedOut ? "The model took too long to answer." : "Could not reach the model provider.",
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
}

const count = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;
