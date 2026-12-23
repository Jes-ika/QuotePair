import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { analyzeExplanation, AnalysisError } from "@/lib/analyze";
import { readSettings } from "@/lib/env";
import { LIMITS } from "@/lib/limits";
import { HttpChatModel, ModelError } from "@/lib/llm";
import { MockChatModel } from "@/lib/mock-model";
import { guard, jsonError } from "../_lib/guards";

/**
 * POST /api/analyze  { topicTitle?, transcript, notes }
 *
 * Grades one explanation against one set of notes. The transcript and notes
 * are used for this request only: nothing is written to disk or a database.
 */

/** Vercel's Hobby plan allows up to this many seconds per function. */
export const maxDuration = 60;

const MAX_BODY_BYTES = 300_000; // ~120k characters at worst, twice the transcript cap

const requestSchema = z.object({
  topicTitle: z.string().trim().max(LIMITS.titleMax, "The topic title is too long.").optional(),
  transcript: z
    .string()
    .min(LIMITS.transcriptMin, `The explanation must be at least ${LIMITS.transcriptMin} characters.`)
    .max(LIMITS.transcriptMax, `The explanation must be at most ${LIMITS.transcriptMax.toLocaleString("en-US")} characters.`),
  notes: z
    .string()
    .min(LIMITS.notesMin, `The notes must be at least ${LIMITS.notesMin} characters.`)
    .max(LIMITS.notesMax, `The notes must be at most ${LIMITS.notesMax.toLocaleString("en-US")} characters.`),
});

const describe = (error: z.ZodError): string =>
  error.issues.map((issue) => `${issue.path.join(".") || "request"}: ${issue.message}`).join("; ");

export async function POST(req: NextRequest) {
  const settings = readSettings(process.env);
  const check = await guard(req, settings, "analyze");
  if (check.rejection) return check.rejection;

  const model = settings.mockModel
    ? new MockChatModel()
    : settings.llm
      ? new HttpChatModel(settings.llm)
      : null;
  if (!model) {
    return jsonError(503, "grader_not_configured", "No model key is configured on this deployment.", check.headers);
  }

  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) {
    return jsonError(413, "too_large", "That request is too large.", check.headers);
  }

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return jsonError(400, "invalid_json", "The request body is not valid JSON.", check.headers);
  }
  const parsed = requestSchema.safeParse(json);
  if (!parsed.success) {
    return jsonError(400, "invalid_request", describe(parsed.error), check.headers);
  }

  try {
    const result = await analyzeExplanation(parsed.data, model);
    return NextResponse.json(result, { headers: { "cache-control": "no-store", ...check.headers } });
  } catch (error) {
    return failure(error, check.headers);
  }
}

/** Turns a failure into a response that says what to do, without leaking provider details. */
function failure(error: unknown, headers: Record<string, string>): NextResponse {
  if (error instanceof AnalysisError) {
    if (error.code === "invalid_input") return jsonError(400, "invalid_request", error.message, headers);
    console.error(`[analyze] ${error.code}`);
    return jsonError(
      502,
      "grader_unreadable",
      "None of the grader's points could be tied to a line of your text. Try explaining in a little more detail.",
      headers,
    );
  }
  if (error instanceof ModelError) {
    // The provider's own message is logged here, server-side only.
    console.error(`[analyze] model ${error.kind}: ${error.message}`);
    if (error.kind === "timeout") return jsonError(504, "grader_timeout", "The grader took too long. Try again.", headers);
    if (error.kind === "not_paid") {
      return jsonError(
        503,
        "grader_not_paid",
        "This deployment's key has no model credit, so explanations can't be checked.",
        headers,
      );
    }
    if (error.status === 429) return jsonError(503, "grader_busy", "The grader is busy right now. Try again in a moment.", headers);
    if (error.status === 401 || error.status === 403) {
      return jsonError(503, "grader_key_rejected", "The model key was rejected. Whoever runs this deployment needs to fix it.", headers);
    }
    return jsonError(502, "grader_failed", "The grader could not answer. Try again.", headers);
  }
  console.error("[analyze] unexpected failure", error);
  return jsonError(500, "internal", "Something went wrong on our side.", headers);
}
