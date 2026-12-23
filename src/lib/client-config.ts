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

/** Fired when the server rejects a request because its passcode is missing or wrong. */
export const PASSCODE_REJECTED_EVENT = "quotepair:passcode-rejected";

export const getPasscode = (): string | null =>
  typeof localStorage === "undefined" ? null : (localStorage.getItem(PASSCODE_KEY) ?? "");

export function setPasscode(passcode: string): void {
  if (typeof localStorage === "undefined") return;
  if (passcode) localStorage.setItem(PASSCODE_KEY, passcode);
  else localStorage.removeItem(PASSCODE_KEY);
}

export function notePasscodeRejected(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(PASSCODE_REJECTED_EVENT));
}
