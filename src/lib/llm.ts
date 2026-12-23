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

export type ModelFailure = "http" | "timeout" | "network" | "empty";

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

const providerMessage = (json: unknown): string => {
  const message = (json as { message?: unknown; error?: { message?: unknown } } | null)?.message;
  return typeof message === "string" ? message.trim().slice(0, 300) : "";
};

/** True when the provider refused the request because of JSON mode itself. */
const rejectsJsonMode = (upstream: Upstream): boolean =>
  upstream.status === 400 && /response_format|json/i.test(providerMessage(upstream.json));

export class HttpChatModel implements ChatModel {
  readonly name: string;
  /** Switched off permanently once the provider says this model has no JSON mode. */
  private jsonMode = true;

  constructor(
    private readonly cfg: HttpModelConfig,
    private readonly fetchImpl: typeof fetch = fetch,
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

    let upstream = await this.post(body);
    if (!upstream.ok && opts.json && this.jsonMode && rejectsJsonMode(upstream)) {
      delete body.response_format;
      this.jsonMode = false;
      upstream = await this.post(body);
    }

    if (!upstream.ok) {
      const detail = providerMessage(upstream.json);
      throw new ModelError(
        `The model provider returned HTTP ${upstream.status}${detail ? `: ${detail}` : ""}`,
        "http",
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

  private async post(body: unknown): Promise<Upstream> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.cfg.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.cfg.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 60_000),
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
