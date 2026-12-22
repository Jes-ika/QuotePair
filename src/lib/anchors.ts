import { z } from "zod";
import { countWords } from "./segment";
import { matchTier, type MatchTier, type QuoteScope, type RawVerdict, type VerdictKind, VERDICT_KINDS } from "./verdicts";

/**
 * The grader never writes a quote. It points at a numbered line and may add a
 * short phrase from that line to highlight. The quote shown to the student is
 * taken from the student's own text, so it is real source text by construction.
 */

/** A line reference: a 1-based line number, or null. Tolerates "4" and "t4". */
const lineRef = z.preprocess((value) => {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isInteger(value) ? value : null;
  if (typeof value === "string") {
    const digits = value.match(/\d+/);
    return digits ? Number(digits[0]) : null;
  }
  return null;
}, z.number().int().nullable());

/** A verdict kind. Tolerates "not in notes" and "Not-In-Notes". */
const kind = z.preprocess((value) => {
  if (typeof value !== "string") return value;
  const normalized = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return (VERDICT_KINDS as readonly string[]).includes(normalized) ? normalized : value;
}, z.enum(VERDICT_KINDS));

const optionalText = z.preprocess(
  (value) => (typeof value === "string" && value.trim() ? value.trim() : null),
  z.string().nullable(),
);

/** One verdict exactly as the model returns it. */
export const modelVerdictSchema = z.object({
  kind,
  concept: z.string().max(120),
  t: lineRef,
  tHighlight: optionalText,
  n: lineRef,
  nHighlight: optionalText,
  explanation: z.string().max(600),
  drillPrompt: optionalText,
});

/** The whole reply. Items are validated one by one so one bad item loses only itself. */
export const modelAnalysisSchema = z.object({
  verdicts: z.array(z.unknown()),
  summary: z.unknown().optional(),
});

export type ModelVerdict = z.infer<typeof modelVerdictSchema>;
export type ModelAnalysis = z.infer<typeof modelAnalysisSchema>;

export interface LineRef {
  line: number | null;
  highlight: string | null;
}

export interface Citation {
  quote: string;
  unit: number | null;
  scope: QuoteScope;
  tier: MatchTier | null;
}

/** A highlight must be at least this many words to be located without a line number. */
const UNANCHORED_MIN_WORDS = 3;

/**
 * Turn a line reference into text taken from `units`.
 *   line valid + highlight found on that line  -> the highlight
 *   line valid                                -> the whole line
 *   line missing + long highlight found       -> the highlight
 *   otherwise                                 -> null (citation failed)
 */
export function resolveCitation(ref: LineRef, units: string[]): Citation | null {
  const highlight = ref.highlight;
  if (ref.line !== null) {
    const index = ref.line - 1;
    const unitText = units[index];
    if (unitText !== undefined) {
      if (highlight) {
        const tier = matchTier(highlight, unitText);
        if (tier) return { quote: highlight, unit: index, scope: "phrase", tier };
      }
      return { quote: unitText, unit: index, scope: "unit", tier: "exact" };
    }
  }
  if (highlight && countWords(highlight) >= UNANCHORED_MIN_WORDS) {
    for (let index = 0; index < units.length; index++) {
      const tier = matchTier(highlight, units[index]!);
      if (tier) return { quote: highlight, unit: index, scope: "phrase", tier };
    }
  }
  return null;
}

/** Build the raw verdict the verifier checks, with both citations resolved. */
export function toRawVerdict(
  item: ModelVerdict,
  tUnits: string[],
  nUnits: string[],
): { raw: RawVerdict; t: Citation | null; n: Citation | null } {
  const t = resolveCitation({ line: item.t, highlight: item.tHighlight }, tUnits);
  const n = resolveCitation({ line: item.n, highlight: item.nHighlight }, nUnits);
  return {
    t,
    n,
    raw: {
      kind: item.kind as VerdictKind,
      concept: item.concept.trim() || "Idea",
      transcriptQuote: t?.quote ?? null,
      noteQuote: n?.quote ?? null,
      transcriptUnit: t?.unit ?? null,
      noteUnit: n?.unit ?? null,
      transcriptScope: t?.scope,
      noteScope: n?.scope,
      explanation: item.explanation.trim(),
      drillPrompt: item.drillPrompt,
    },
  };
}
