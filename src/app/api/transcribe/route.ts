import { NextResponse, type NextRequest } from "next/server";
import { readSettings } from "@/lib/env";
import { SttError, transcribeUpstream } from "@/lib/stt-upstream";
import { guard, jsonError } from "../_lib/guards";

/**
 * POST /api/transcribe  multipart: file (one short audio clip), previousText?, hotwords?
 *
 * Forwards one clip to the speech service and returns { text }. The browser
 * cuts a long recording into clips itself, so each request stays small and,
 * for glm-asr, under its 30-second limit.
 */

export const maxDuration = 60;

/** 25 seconds of 16 kHz 16-bit mono audio is 800 kB; anything much larger is not ours. */
const MAX_CLIP_BYTES = 2_500_000;
const MAX_HOTWORDS = 100;

const okFilename = (name: string): string =>
  /^[\w.-]{1,64}$/.test(name) && name !== "." && name !== ".." ? name : "clip.wav";

function readHotwords(value: FormDataEntryValue | null): string[] {
  if (typeof value !== "string") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((word): word is string => typeof word === "string")
    .map((word) => word.trim().slice(0, 64))
    .filter(Boolean)
    .slice(0, MAX_HOTWORDS);
}

export async function POST(req: NextRequest) {
  const settings = readSettings(process.env);
  const check = await guard(req, settings, "transcribe");
  if (check.rejection) return check.rejection;

  if (!settings.stt) {
    return jsonError(503, "stt_not_configured", "This deployment has no speech service configured.", check.headers);
  }

  const form = await req.formData().catch(() => null);
  if (!form) return jsonError(400, "invalid_request", "Expected multipart form data.", check.headers);

  const file = form.get("file");
  if (!(file instanceof Blob)) return jsonError(400, "invalid_request", "Missing audio clip.", check.headers);
  if (file.size === 0) return jsonError(400, "invalid_request", "The audio clip is empty.", check.headers);
  if (file.size > MAX_CLIP_BYTES) {
    return jsonError(413, "too_large", "That audio clip is too large.", check.headers);
  }

  const previous = form.get("previousText");
  const previousText = typeof previous === "string" ? previous : "";

  try {
    const text = await transcribeUpstream(settings.stt, {
      audio: file,
      filename: file instanceof File && file.name ? okFilename(file.name) : "clip.wav",
      previousText,
      hotwords: readHotwords(form.get("hotwords")),
    });
    return NextResponse.json({ text }, { headers: { "cache-control": "no-store", ...check.headers } });
  } catch (error) {
    return failure(error, check.headers);
  }
}

function failure(error: unknown, headers: Record<string, string>): NextResponse {
  if (error instanceof SttError) {
    console.error(`[transcribe] speech ${error.kind}: ${error.message}`);
    if (error.kind === "timeout") return jsonError(504, "stt_timeout", "Transcription took too long. Try again.", headers);
    if (error.kind === "not_paid") {
      return jsonError(
        503,
        "stt_not_paid",
        "This deployment's key has no speech credit, so recordings can't be sent for transcription.",
        headers,
      );
    }
    if (error.kind === "too_large" || error.status === 413) return jsonError(413, "too_large", "That audio clip is too large.", headers);
    if (error.status === 401 || error.status === 403) {
      return jsonError(503, "stt_key_rejected", "The speech key was rejected. Whoever runs this deployment needs to fix it.", headers);
    }
    if (error.status === 429) return jsonError(503, "stt_busy", "The speech service is busy right now. Try again in a moment.", headers);
    return jsonError(502, "stt_failed", "The recording could not be transcribed. You can type your explanation instead.", headers);
  }
  console.error("[transcribe] unexpected failure", error);
  return jsonError(500, "internal", "Something went wrong on our side.", headers);
}
