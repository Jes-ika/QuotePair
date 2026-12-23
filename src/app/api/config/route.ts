import { readSettings } from "@/lib/env";

/** Tells the browser what this deployment can do, without revealing any secret. */
export async function GET() {
  const settings = readSettings(process.env);
  return Response.json(
    {
      grader: settings.mockModel ? "mock" : settings.llm ? "model" : "none",
      stt: {
        available: settings.stt !== null,
        /** Longest clip the speech service accepts, or null when it has no limit. */
        maxChunkSeconds: settings.stt?.maxChunkSeconds ?? null,
      },
      passcodeRequired: settings.passcode !== null,
      limits: {
        checksPerWindow: settings.limits.analyze.limit,
        windowMinutes: settings.limits.analyze.windowMs / 60_000,
      },
    },
    { headers: { "cache-control": "no-store" } },
  );
}
