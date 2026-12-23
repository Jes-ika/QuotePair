import { getPasscode, notePasscodeRejected } from "./client-config";

/**
 * Calls to QuotePair's own API. Every failure comes back as one error type
 * carrying the server's code and message, so screens can give specific advice.
 */

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly code: string,
    /** HTTP status; 0 when the server was never reached. */
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

/** True when the browser has no network (used to word the message). */
const isOffline = (): boolean => typeof navigator !== "undefined" && navigator.onLine === false;

async function send(url: string, init: RequestInit, signal?: AbortSignal): Promise<Response> {
  try {
    return await fetch(url, { ...init, headers: { ...init.headers, ...withPasscode() }, signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiRequestError(
      isOffline() ? "You appear to be offline." : "The server could not be reached.",
      "network",
      0,
    );
  }
}

function withPasscode(): Record<string, string> {
  const passcode = getPasscode();
  return passcode ? { "x-qp-passcode": passcode } : {};
}

/** Turns a non-OK response into an ApiRequestError, and asks for the passcode on a 401. */
async function fail(response: Response): Promise<never> {
  const error = await readApiError(response);
  if (response.status === 401) notePasscodeRejected();
  throw new ApiRequestError(error.message, error.code, response.status);
}

export async function postJson<TReturn>(url: string, body: unknown, signal?: AbortSignal): Promise<TReturn> {
  const response = await send(
    url,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    signal,
  );
  if (!response.ok) await fail(response);
  return (await response.json()) as TReturn;
}

export async function postForm<TReturn>(url: string, form: FormData, signal?: AbortSignal): Promise<TReturn> {
  const response = await send(url, { method: "POST", body: form }, signal);
  if (!response.ok) await fail(response);
  return (await response.json()) as TReturn;
}

/** The error body every API route returns on failure: { error: { code, message } }. */
export interface ApiError {
  code: string;
  message: string;
}

export async function readApiError(response: Response): Promise<ApiError> {
  const fallback = { code: "http_error", message: `The server answered ${response.status}.` };
  try {
    const body = (await response.json()) as { error?: Partial<ApiError> };
    return {
      code: typeof body.error?.code === "string" ? body.error.code : fallback.code,
      message: typeof body.error?.message === "string" ? body.error.message : fallback.message,
    };
  } catch {
    return fallback;
  }
}
