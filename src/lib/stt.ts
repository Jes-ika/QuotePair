import { apiHeaders, readApiError } from "./client-config";

/** A speech request that failed, with the server's own explanation. */
export class TranscriptionError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "TranscriptionError";
  }
}

export interface TranscribeOptions {
  /** Technical words from the notes, to bias recognition. */
  hotwords?: string[];
  signal?: AbortSignal;
  /** Called after each clip: (clips done, clips total). */
  onProgress?: (done: number, total: number) => void;
}

/**
 * Sends the clips to the server one at a time, in order. Each clip after the
 * first carries the text so far, so the recognizer hears it as one continuous
 * explanation. Returns the joined transcript.
 */
export async function transcribeClips(clips: Blob[], opts: TranscribeOptions = {}): Promise<string> {
  const parts: string[] = [];
  for (let i = 0; i < clips.length; i++) {
    const form = new FormData();
    form.append("file", clips[i]!, `clip-${i}.wav`);
    const previous = parts.at(-1);
    if (previous) form.append("previousText", previous);
    if (opts.hotwords?.length) form.append("hotwords", JSON.stringify(opts.hotwords));

    const response = await fetch("/api/transcribe", {
      method: "POST",
      body: form,
      headers: apiHeaders(),
      signal: opts.signal,
    });
    if (!response.ok) {
      const error = await readApiError(response);
      throw new TranscriptionError(error.message, error.code, response.status);
    }
    const body = (await response.json()) as { text?: unknown };
    if (typeof body.text !== "string") {
      throw new TranscriptionError("The server returned no transcript.", "bad_response", response.status);
    }
    parts.push(body.text.trim());
    opts.onProgress?.(i + 1, clips.length);
  }
  return parts.filter(Boolean).join(" ");
}
