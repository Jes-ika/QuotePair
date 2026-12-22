import { z } from "zod";

/**
 * QuotePair verdict rules.
 *
 * Verdict            | transcript quote | note quote | meaning
 * -------------------|------------------|------------|-------------------------------------------
 * covered / partial  | required         | required   | you said it; notes support it (fully/partly)
 * contradicts        | required         | required   | your sentence conflicts with a note line
 * missing            | forbidden        | required   | notes cover it; you never addressed it
 * not_in_notes       | required         | forbidden  | you said something the notes don't cover
 *
 * Degradation (a required quote that is absent or fails verification):
 *   covered/partial/contradicts:
 *     - transcript fails AND note fails   -> verdict dropped
 *     - transcript fails, note valid      -> degrades to `missing`
 *     - transcript valid, note fails      -> degrades to `not_in_notes`
 *   missing:    note fails                -> dropped
 *   not_in_notes: transcript fails        -> dropped
 *
 * Invariant: every surviving verdict carries at least one verified citation.
 */

export const VERDICT_KINDS = [
  "covered",
  "partial",
  "contradicts",
  "missing",
  "not_in_notes",
] as const;

export type VerdictKind = (typeof VERDICT_KINDS)[number];

export type MatchTier = "exact" | "normalized" | "ci_normalized";

export interface RawVerdict {
  kind: VerdictKind;
  concept: string;
  transcriptQuote?: string | null;
  noteQuote?: string | null;
  explanation: string;
  drillPrompt?: string | null;
}

export interface VerifiedQuote {
  text: string;
  tier: MatchTier;
}

export interface VerifiedVerdict {
  kind: VerdictKind;
  concept: string;
  transcriptQuote: VerifiedQuote | null;
  noteQuote: VerifiedQuote | null;
  explanation: string;
  drillPrompt: string | null;
  degradedFrom: VerdictKind | null;
}

export type DropReason =
  | "both_quotes_failed"
  | "transcript_quote_failed"
  | "note_quote_failed"
  | "duplicate_concept"
  | "empty";

export interface DroppedVerdict {
  concept: string;
  originalKind: VerdictKind;
  reason: DropReason;
}

export interface VerificationResult {
  verdicts: VerifiedVerdict[];
  dropped: DroppedVerdict[];
}

/** Zod schema for the model's raw JSON output (before verification). */
export const rawVerdictSchema = z.object({
  kind: z.enum(VERDICT_KINDS),
  concept: z.string().min(1).max(120),
  transcriptQuote: z.string().nullable().optional(),
  noteQuote: z.string().nullable().optional(),
  explanation: z.string().min(1).max(600),
  drillPrompt: z.string().nullable().optional(),
});

export const rawAnalysisSchema = z.object({
  verdicts: z.array(rawVerdictSchema).min(1).max(24),
  summary: z.string().max(500).optional(),
});

// ---------------------------------------------------------------------------
// Quote matching
// ---------------------------------------------------------------------------

const collapseWs = (s: string): string => s.replace(/\s+/g, " ").trim();

/**
 * Verify `quote` appears in `source`. Tiers, strictest first:
 *   exact         — byte-for-byte substring
 *   normalized    — substring after collapsing whitespace runs
 *   ci_normalized — substring after additionally lowercasing (and folding quotes)
 * Returns null when the quote cannot be located in the source at all.
 * The tier is surfaced in the UI; a lower tier is honesty, not failure.
 */
export function verifyQuote(
  quote: string | null | undefined,
  source: string,
): VerifiedQuote | null {
  if (!quote || quote.trim().length === 0) return null;
  const q = quote.trim();
  if (source.includes(q)) return { text: q, tier: "exact" };

  const nq = collapseWs(q);
  const ns = collapseWs(source);
  if (ns.includes(nq)) return { text: nq, tier: "normalized" };

  const fold = (s: string): string =>
    s.toLowerCase().replace(/[“”„]/g, '"').replace(/[‘’]/g, "'");
  if (fold(ns).includes(fold(nq))) return { text: nq, tier: "ci_normalized" };

  return null;
}

/** Which quotes each verdict kind requires. Forbidden ones are stripped. */
const REQUIRED: Record<VerdictKind, { transcript: boolean; note: boolean }> = {
  covered: { transcript: true, note: true },
  partial: { transcript: true, note: true },
  contradicts: { transcript: true, note: true },
  missing: { transcript: false, note: true },
  not_in_notes: { transcript: true, note: false },
};

const cap = (s: string, n: number): string =>
  s.length <= n ? s : s.slice(0, n - 1).trimEnd() + "…";

/**
 * Verify one raw verdict against transcript and notes. Returns either a
 * verified verdict (possibly degraded) or a drop record.
 */
export function verifyVerdict(
  raw: RawVerdict,
  transcript: string,
  notes: string,
): { verdict: VerifiedVerdict } | { dropped: DroppedVerdict } {
  const req = REQUIRED[raw.kind];

  // Quotes forbidden for this kind are stripped, never trusted.
  const tQuote = req.transcript
    ? verifyQuote(raw.transcriptQuote, transcript)
    : null;
  const nQuote = req.note ? verifyQuote(raw.noteQuote, notes) : null;

  const base = {
    concept: cap(raw.concept.trim(), 120),
    explanation: cap(raw.explanation.trim(), 600),
    drillPrompt: raw.drillPrompt?.trim() || null,
  };

  if (base.concept.length === 0 || base.explanation.length === 0) {
    return {
      dropped: { concept: raw.concept || "(empty)", originalKind: raw.kind, reason: "empty" },
    };
  }

  if (req.transcript && req.note) {
    if (!tQuote && !nQuote) {
      return {
        dropped: { ...pick(raw), reason: "both_quotes_failed" },
      };
    }
    if (!tQuote) {
      return {
        verdict: { ...base, kind: "missing", transcriptQuote: null, noteQuote: nQuote, degradedFrom: raw.kind },
      };
    }
    if (!nQuote) {
      return {
        verdict: { ...base, kind: "not_in_notes", transcriptQuote: tQuote, noteQuote: null, degradedFrom: raw.kind },
      };
    }
    return {
      verdict: { ...base, kind: raw.kind, transcriptQuote: tQuote, noteQuote: nQuote, degradedFrom: null },
    };
  }

  if (req.note) {
    // missing: note citation is the whole verdict
    if (!nQuote) {
      return { dropped: { ...pick(raw), reason: "note_quote_failed" } };
    }
    return {
      verdict: { ...base, kind: "missing", transcriptQuote: null, noteQuote: nQuote, degradedFrom: null },
    };
  }

  // not_in_notes: transcript citation is the whole verdict
  if (!tQuote) {
    return { dropped: { ...pick(raw), reason: "transcript_quote_failed" } };
  }
  return {
    verdict: { ...base, kind: "not_in_notes", transcriptQuote: tQuote, noteQuote: null, degradedFrom: null },
  };

  function pick(r: RawVerdict): { concept: string; originalKind: VerdictKind } {
    return { concept: base.concept, originalKind: r.kind };
  }
}

/** Verify a batch; dedupes repeated concepts (first occurrence wins). */
export function verifyVerdicts(
  raws: RawVerdict[],
  transcript: string,
  notes: string,
): VerificationResult {
  const verdicts: VerifiedVerdict[] = [];
  const dropped: DroppedVerdict[] = [];
  const seen = new Set<string>();
  const norm = (s: string) => collapseWs(s).toLowerCase();

  for (const raw of raws) {
    const key = norm(raw.concept);
    if (key.length > 0 && seen.has(key)) {
      dropped.push({ concept: raw.concept, originalKind: raw.kind, reason: "duplicate_concept" });
      continue;
    }
    const out = verifyVerdict(raw, transcript, notes);
    if ("dropped" in out) dropped.push(out.dropped);
    else {
      seen.add(key);
      verdicts.push(out.verdict);
    }
  }
  return { verdicts, dropped };
}

/** Gap flags are the verdicts a learner must act on. Used by the eval harness. */
export const isGap = (v: VerifiedVerdict): boolean =>
  v.kind === "partial" || v.kind === "contradicts" || v.kind === "missing" || v.kind === "not_in_notes";
