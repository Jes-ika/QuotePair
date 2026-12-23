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
 * A verdict keeps the kind it was given or it is dropped. A required citation
 * that cannot be tied to a real line drops the verdict (after one repair
 * attempt); it is never turned into a different kind, because each kind is a
 * claim about how two specific lines relate, and a weaker claim may be false.
 *
 * Invariant: every surviving verdict carries every citation its kind requires.
 */

export const VERDICT_KINDS = [
  "covered",
  "partial",
  "contradicts",
  "missing",
  "not_in_notes",
] as const;

export type VerdictKind = (typeof VERDICT_KINDS)[number];

/** How tightly a quote had to be matched to find it in the source. */
export type MatchTier = "exact" | "normalized" | "ci_normalized";

/** `phrase`: a few verified words. `unit`: the whole numbered line was taken. */
export type QuoteScope = "phrase" | "unit";

export interface RawVerdict {
  kind: VerdictKind;
  concept: string;
  transcriptQuote?: string | null;
  noteQuote?: string | null;
  /** Where the quotes were located, when known. */
  transcriptUnit?: number | null;
  noteUnit?: number | null;
  transcriptScope?: QuoteScope;
  noteScope?: QuoteScope;
  explanation: string;
  drillPrompt?: string | null;
}

export interface VerifiedQuote {
  /** The verified text: either the phrase or the whole line. */
  text: string;
  tier: MatchTier;
  /** Index of the line the quote was found on, if located. */
  unit: number | null;
  scope: QuoteScope;
  /** The full line, for showing the quote in context. */
  context: string | null;
}

export interface VerifiedVerdict {
  kind: VerdictKind;
  concept: string;
  /** Null only for `missing`, which has no transcript side. */
  transcriptQuote: VerifiedQuote | null;
  /** Null only for `not_in_notes`, which has no notes side. */
  noteQuote: VerifiedQuote | null;
  explanation: string;
  drillPrompt: string | null;
}

export type DropReason =
  | "both_quotes_failed"
  | "transcript_quote_failed"
  | "note_quote_failed"
  | "superseded_by_flag"
  | "duplicate_concept"
  | "duplicate_anchor"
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

/** Zod schema for one verdict after its citations have been resolved. */
export const rawVerdictSchema = z.object({
  kind: z.enum(VERDICT_KINDS),
  concept: z.string().min(1).max(120),
  transcriptQuote: z.string().nullable().optional(),
  noteQuote: z.string().nullable().optional(),
  transcriptUnit: z.number().int().nullable().optional(),
  noteUnit: z.number().int().nullable().optional(),
  transcriptScope: z.enum(["phrase", "unit"]).optional(),
  noteScope: z.enum(["phrase", "unit"]).optional(),
  explanation: z.string().min(1).max(600),
  drillPrompt: z.string().nullable().optional(),
});

// ---------------------------------------------------------------------------
// Quote matching
// ---------------------------------------------------------------------------

const collapseWs = (s: string): string => s.replace(/\s+/g, " ").trim();
const foldCase = (s: string): string =>
  s.toLowerCase().replace(/[\u201c\u201d\u201e]/g, '"').replace(/[\u2018\u2019]/g, "'");

/**
 * How `quote` can be found in `source`, strictest tier first, or null when it
 * cannot be located at all:
 *   exact         — byte-for-byte substring
 *   normalized    — substring once runs of whitespace are collapsed
 *   ci_normalized — substring once case and curly quotes are also folded
 */
export function matchTier(quote: string, source: string): MatchTier | null {
  if (!quote) return null;
  if (source.includes(quote)) return "exact";
  const nq = collapseWs(quote);
  if (!nq) return null;
  if (collapseWs(source).includes(nq)) return "normalized";
  return foldCase(collapseWs(source)).includes(foldCase(nq)) ? "ci_normalized" : null;
}

/**
 * Verify `quote` appears in `source`. Returns null when it cannot be located.
 * `loc` carries where the quote was resolved (line number, scope, context).
 */
export function verifyQuote(
  quote: string | null | undefined,
  source: string,
  loc: { unit?: number | null; scope?: QuoteScope; context?: string | null } = {},
): VerifiedQuote | null {
  if (!quote || quote.trim().length === 0) return null;
  const text = quote.trim();
  const tier = matchTier(text, source);
  if (tier === null) return null;
  const unit = loc.unit ?? null;
  return {
    text,
    tier,
    unit,
    scope: loc.scope ?? "phrase",
    context: loc.context ?? null,
  };
}

/** Which quotes each verdict kind requires. Forbidden ones are stripped. */
const REQUIRED: Record<VerdictKind, { transcript: boolean; note: boolean }> = {
  covered: { transcript: true, note: true },
  partial: { transcript: true, note: true },
  contradicts: { transcript: true, note: true },
  missing: { transcript: false, note: true },
  not_in_notes: { transcript: true, note: false },
};

const cap = (s: string, n: number): string => (s.length <= n ? s : s.slice(0, n - 1).trimEnd() + "\u2026");

/**
 * Verify one raw verdict against transcript and notes. Returns either a
 * verdict with every citation its kind requires, or a drop record.
 */
export function verifyVerdict(
  raw: RawVerdict,
  transcript: string,
  notes: string,
): { verdict: VerifiedVerdict } | { dropped: DroppedVerdict } {
  const req = REQUIRED[raw.kind];

  // Quotes forbidden for this kind are stripped, never trusted.
  const tQuote = req.transcript
    ? verifyQuote(raw.transcriptQuote, transcript, {
        unit: raw.transcriptUnit,
        scope: raw.transcriptScope,
      })
    : null;
  const nQuote = req.note
    ? verifyQuote(raw.noteQuote, notes, {
        unit: raw.noteUnit,
        scope: raw.noteScope,
      })
    : null;

  const concept = cap(raw.concept.trim(), 120);
  const explanation = cap(raw.explanation.trim(), 600);
  const base = {
    explanation,
    drillPrompt: raw.drillPrompt?.trim() || null,
  };

  if (concept.length === 0 || explanation.length === 0) {
    return {
      dropped: { concept: raw.concept || "(empty)", originalKind: raw.kind, reason: "empty" },
    };
  }

  if (req.transcript && req.note) {
    if (!tQuote && !nQuote) {
      return { dropped: { concept, originalKind: raw.kind, reason: "both_quotes_failed" } };
    }
    if (!tQuote) {
      return { dropped: { concept, originalKind: raw.kind, reason: "transcript_quote_failed" } };
    }
    if (!nQuote) {
      return { dropped: { concept, originalKind: raw.kind, reason: "note_quote_failed" } };
    }
  } else if (req.note) {
    // missing: the note citation is the whole verdict
    if (!nQuote) return { dropped: { concept, originalKind: raw.kind, reason: "note_quote_failed" } };
  } else {
    // not_in_notes: the transcript citation is the whole verdict
    if (!tQuote) return { dropped: { concept, originalKind: raw.kind, reason: "transcript_quote_failed" } };
  }

  return {
    verdict: { kind: raw.kind, concept, transcriptQuote: tQuote, noteQuote: nQuote, ...base },
  };
}

const anchorOf = (v: VerifiedVerdict): string => {
  const t = v.transcriptQuote?.unit ?? "-";
  const n = v.noteQuote?.unit ?? "-";
  return `${v.kind}|${t}|${n}`;
};

/**
 * Verify a batch. Repeated concepts and repeated (kind, line, line) anchors
 * are dropped; on a notes line that carries disagreeing verdicts, the flag is
 * kept and the reassurance goes.
 */
export function verifyVerdicts(
  raws: RawVerdict[],
  transcript: string,
  notes: string,
): VerificationResult {
  const verdicts: VerifiedVerdict[] = [];
  const dropped: DroppedVerdict[] = [];
  const seenConcepts = new Set<string>();
  const seenAnchors = new Set<string>();

  const accept = (v: VerifiedVerdict) => {
    seenConcepts.add(collapseWs(v.concept).toLowerCase());
    if (v.transcriptQuote?.unit != null || v.noteQuote?.unit != null) {
      seenAnchors.add(anchorOf(v));
    }
    verdicts.push(v);
  };

  for (const raw of raws) {
    const key = collapseWs(raw.concept).toLowerCase();
    if (key && seenConcepts.has(key)) {
      dropped.push({ concept: raw.concept, originalKind: raw.kind, reason: "duplicate_concept" });
      continue;
    }
    const out = verifyVerdict(raw, transcript, notes);
    if ("dropped" in out) {
      dropped.push(out.dropped);
      continue;
    }
    const v = out.verdict;
    const anchored = v.transcriptQuote?.unit != null || v.noteQuote?.unit != null;
    if (anchored && seenAnchors.has(anchorOf(v))) {
      dropped.push({ concept: v.concept, originalKind: raw.kind, reason: "duplicate_anchor" });
      continue;
    }
    accept(v);
  }

  settleNotesLines(verdicts, dropped);
  return { verdicts, dropped };
}

/**
 * The grader is asked for one verdict per notes line. When it sends verdicts
 * that disagree about a line, the student is shown the flag, never the
 * reassurance: a line a transcript line is cited against has been addressed,
 * so it cannot also be "missing", and a line that is contradicted or only
 * partly there has no use for a "covered". The grader's first verdict stays.
 */
function settleNotesLines(verdicts: VerifiedVerdict[], dropped: DroppedVerdict[]): void {
  const byLine = new Map<number, VerifiedVerdict[]>();
  for (const v of verdicts) {
    const line = v.noteQuote?.unit;
    if (line != null) byLine.set(line, [...(byLine.get(line) ?? []), v]);
  }

  const redundant = new Set<VerifiedVerdict>();
  for (const group of byLine.values()) {
    const kinds = new Set(group.map((v) => v.kind));
    if (kinds.size < 2) continue;
    const addressed = kinds.has("partial") || kinds.has("contradicts");
    for (const v of group) {
      if (v.kind === "covered" || (v.kind === "missing" && addressed)) redundant.add(v);
    }
  }

  for (let i = verdicts.length - 1; i >= 0; i--) {
    const verdict = verdicts[i]!;
    if (!redundant.has(verdict)) continue;
    verdicts.splice(i, 1);
    dropped.push({ concept: verdict.concept, originalKind: verdict.kind, reason: "superseded_by_flag" });
  }
}

/** Gap flags are the verdicts a learner must act on. Used by the eval harness. */
export const isGap = (v: VerifiedVerdict): boolean =>
  v.kind === "partial" || v.kind === "contradicts" || v.kind === "missing" || v.kind === "not_in_notes";
