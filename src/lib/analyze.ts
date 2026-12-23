import { modelAnalysisSchema, modelVerdictSchema, toRawVerdict, type ModelVerdict } from "./anchors";
import { LIMITS } from "./limits";
import { buildAnalysisMessages, citationRepairRequest, formatRepairRequest } from "./prompts";
import { segmentText } from "./segment";
import type { AnalysisResult, ChatMessage, ChatModel, RepairKind } from "./types";
import { verifyVerdicts, type DropReason, type RawVerdict } from "./verdicts";

export { LIMITS };

/**
 * Check one explanation against one set of notes:
 *   1. split both into numbered lines
 *   2. ask the model to point at lines
 *   3. take the quoted text from the lines themselves
 *   4. verify every verdict against the verdict table
 * At most two model calls: the first, and one repair (unreadable JSON, or line
 * numbers that do not exist).
 */

const MAX_CALLS = 2;
const CITATION_FAILURES: ReadonlySet<DropReason> = new Set<DropReason>([
  "both_quotes_failed",
  "transcript_quote_failed",
  "note_quote_failed",
]);

export type AnalysisFailure = "invalid_input" | "bad_output" | "empty_output";

export class AnalysisError extends Error {
  constructor(
    readonly code: AnalysisFailure,
    message: string,
  ) {
    super(message);
    this.name = "AnalysisError";
  }
}

export interface AnalysisInput {
  topicTitle?: string;
  transcript: string;
  notes: string;
}

interface Parsed {
  items: ModelVerdict[];
  summary: string;
  /** Replies that were not shaped like a verdict at all. */
  invalid: number;
}

/** Pull the JSON object out of a model reply, tolerating code fences and stray prose. */
export function extractJSON(text: string): unknown {
  let body = text.trim();
  const fences = [...body.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)]
    .map((match) => match[1] ?? "")
    .filter((inner) => inner.includes("{"));
  if (fences.length > 0) body = fences[fences.length - 1]!.trim();
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end <= start) throw new SyntaxError("No JSON object in reply");
  return JSON.parse(body.slice(start, end + 1));
}

/** Read a reply. Returns null when it is not the expected object at all. */
function parseAnalysis(text: string): Parsed | null {
  let json: unknown;
  try {
    json = extractJSON(text);
  } catch {
    return null;
  }
  const top = modelAnalysisSchema.safeParse(json);
  if (!top.success) return null;

  const items: ModelVerdict[] = [];
  let invalid = 0;
  for (const raw of top.data.verdicts) {
    const item = modelVerdictSchema.safeParse(raw);
    if (item.success) items.push(item.data);
    else invalid += 1;
  }
  const summary = typeof top.data.summary === "string" ? top.data.summary.trim().slice(0, 500) : "";
  return { items, summary, invalid };
}

/** Resolve every item's citations into the raw verdicts the verifier checks. */
function resolveAll(items: ModelVerdict[], tUnits: string[], nUnits: string[]): RawVerdict[] {
  return items.map((item) => toRawVerdict(item, tUnits, nUnits).raw);
}

export async function analyzeExplanation(
  input: AnalysisInput,
  model: ChatModel,
  deps: { now?: () => number } = {},
): Promise<AnalysisResult> {
  const now = deps.now ?? Date.now;
  const started = now();

  const transcript = input.transcript.trim();
  const notes = input.notes.trim();
  if (transcript.length < LIMITS.transcriptMin || transcript.length > LIMITS.transcriptMax) {
    throw new AnalysisError(
      "invalid_input",
      `The explanation must be between ${LIMITS.transcriptMin} and ${LIMITS.transcriptMax} characters.`,
    );
  }
  if (notes.length < LIMITS.notesMin || notes.length > LIMITS.notesMax) {
    throw new AnalysisError(
      "invalid_input",
      `The notes must be between ${LIMITS.notesMin} and ${LIMITS.notesMax} characters.`,
    );
  }

  const tUnits = segmentText(transcript).map((unit) => unit.text);
  const nUnits = segmentText(notes).map((unit) => unit.text);
  if (tUnits.length === 0 || nUnits.length === 0) {
    throw new AnalysisError("invalid_input", "There is nothing to read in the explanation or the notes.");
  }
  if (nUnits.length > LIMITS.notesMaxLines) {
    throw new AnalysisError(
      "invalid_input",
      `These notes run to ${nUnits.length} numbered lines, and one check covers ${LIMITS.notesMaxLines}. Add them as two topics.`,
    );
  }
  const tSource = tUnits.join("\n");
  const nSource = nUnits.join("\n");
  // Room for one verdict per line plus thinking. A reply cut off at the cap is unreadable.
  const budget = Math.min(6000, Math.max(2400, 1500 + 130 * (nUnits.length + tUnits.length)));

  let calls = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  const call = async (messages: ChatMessage[], maxTokens: number) => {
    const turn = await model.complete(messages, { json: true, maxTokens });
    calls += 1;
    promptTokens += turn.promptTokens ?? 0;
    completionTokens += turn.completionTokens ?? 0;
    return turn;
  };

  const messages = buildAnalysisMessages(input.topicTitle, tUnits, nUnits);
  const first = await call(messages, budget);
  const history: ChatMessage[] = [...messages, { role: "assistant", content: first.text }];

  let repair: RepairKind = "none";
  let parsed = parseAnalysis(first.text);
  if (!parsed) {
    const again = await call([...history, { role: "user", content: formatRepairRequest() }], budget);
    repair = "format";
    parsed = parseAnalysis(again.text);
    if (!parsed) throw new AnalysisError("bad_output", "The grader did not return a readable analysis.");
  }

  let raws = resolveAll(parsed.items, tUnits, nUnits);
  let invalidItems = parsed.invalid;

  const failed = verifyVerdicts(raws, tSource, nSource).dropped.filter((d) =>
    CITATION_FAILURES.has(d.reason),
  );
  let unrescued = failed;
  if (failed.length > 0 && calls < MAX_CALLS) {
    const again = await call(
      [
        ...history,
        { role: "user", content: citationRepairRequest(failed.map((d) => ({ kind: d.originalKind, concept: d.concept }))) },
      ],
      1600,
    );
    repair = "citations";
    const repaired = parseAnalysis(again.text);
    if (repaired) {
      invalidItems += repaired.invalid;
      const rescued = new Set(repaired.items.map((item) => item.concept.trim().toLowerCase()));
      const failedConcepts = new Set(failed.map((d) => d.concept.trim().toLowerCase()));
      // The thrown-away verdicts are replaced by whatever the repair returns for them.
      raws = [...raws.filter((raw) => !failedConcepts.has(raw.concept.trim().toLowerCase())), ...resolveAll(repaired.items, tUnits, nUnits)];
      unrescued = failed.filter((d) => !rescued.has(d.concept.trim().toLowerCase()));
    }
  }

  const { verdicts, dropped } = verifyVerdicts(raws, tSource, nSource);
  if (verdicts.length === 0) {
    throw new AnalysisError("empty_output", "No point could be tied to a real line of the explanation or the notes.");
  }
  // Verdicts the repair did not bring back are still reported, so nothing is lost silently.
  dropped.push(...unrescued);

  // The full line each quote came from, so the report can show it in context.
  for (const verdict of verdicts) {
    const { transcriptQuote, noteQuote } = verdict;
    if (transcriptQuote?.unit != null) transcriptQuote.context = tUnits[transcriptQuote.unit] ?? null;
    if (noteQuote?.unit != null) noteQuote.context = nUnits[noteQuote.unit] ?? null;
  }

  return {
    verdicts,
    dropped,
    summary: parsed.summary,
    units: { t: tUnits, n: nUnits },
    meta: {
      model: model.name,
      calls,
      repair,
      invalidItems,
      promptTokens,
      completionTokens,
      durationMs: Math.max(0, now() - started),
    },
  };
}
