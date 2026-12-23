"use client";

/**
 * What this deployment can do, and the optional passcode. Fetched once.
 */

export interface AppConfig {
  grader: "model" | "mock" | "none";
  stt: { available: boolean; maxChunkSeconds: number | null };
  passcodeRequired: boolean;
  limits: { checksPerWindow: number; windowMinutes: number };
}

let cached: Promise<AppConfig> | null = null;

export function loadConfig(): Promise<AppConfig> {
  cached ??= fetch("/api/config", { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) throw new Error(`config: HTTP ${response.status}`);
      return (await response.json()) as AppConfig;
    })
    .catch((error: unknown) => {
      cached = null;
      throw error;
    });
  return cached;
}

const PASSCODE_KEY = "quotepair.passcode";

export const getPasscode = (): string | null =>
  typeof localStorage === "undefined" ? null : (localStorage.getItem(PASSCODE_KEY) ?? "");

export function setPasscode(passcode: string): void {
  if (typeof localStorage === "undefined") return;
  if (passcode) localStorage.setItem(PASSCODE_KEY, passcode);
  else localStorage.removeItem(PASSCODE_KEY);
}

/** Headers every API request from this browser sends. */
export const apiHeaders = (): Record<string, string> => {
  const passcode = getPasscode();
  return passcode ? { "x-qp-passcode": passcode } : {};
};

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
