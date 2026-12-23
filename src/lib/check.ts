import type { AnalysisResult } from "./types";
import { postJson } from "./api";

/** Asks the server to grade one explanation against one set of notes. */
export async function checkExplanation(
  input: { topicTitle?: string; transcript: string; notes: string },
  signal?: AbortSignal,
): Promise<AnalysisResult> {
  return postJson<AnalysisResult>("/api/analyze", input, signal);
}
