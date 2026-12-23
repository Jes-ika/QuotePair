import type { AnalysisResult } from "./types";
import type { VerdictKind } from "./verdicts";

/**
 * Scores one graded explanation against its label, exactly as
 * docs/labeling-protocol.md defines the numbers. Pure arithmetic over lines:
 * a prediction and a label are matched by line number, with no judgement
 * made here.
 */

/** A notes line as the labeler judged it. */
export type LabelStatus = "covered" | "partial" | "contradicted" | "missing";

export interface Label {
  id: string;
  title?: string;
  /** ISO date. Must be earlier than any run it is scored against. */
  labeledAt: string;
  labeler: string;
  /** "ai" when a model drafted the label. It counts only once a person has checked every line. */
  draftedBy?: "human" | "ai";
  /** Initials of the person who checked every line against the numbered text. */
  verifiedBy?: string | null;
  /** Who agreed the label applies to. A `missing` label has none. */
  secondReader?: string | null;
  notes: { n: number; status: LabelStatus; t?: number[] }[];
  /** Transcript lines that assert a fact the notes do not cover. */
  claims: { t: number }[];
}

export interface Miss {
  id: string;
  n: number;
  status: LabelStatus;
  /** True when the grader said nothing at all about this line. */
  silent: boolean;
}

export interface FalseAlarm {
  id: string;
  n: number;
  kinds: VerdictKind[];
}

export interface Scored {
  /** Graded runs: each example is graded `runs` times. */
  runs: number;
  // 1. Gap flags over notes lines.
  flagged: number;
  trueGaps: number;
  hits: number;
  // 2. Listed, so each can be looked at.
  misses: Miss[];
  falseAlarms: FalseAlarm[];
  // 3. Kind agreement among located flags.
  kindMatches: number;
  // 4. not_in_notes claims over transcript lines.
  claimsFlagged: number;
  trueClaims: number;
  claimHits: number;
  // 5. Citation correctness, among located flags that carry a transcript line.
  cited: number;
  citeExact: number;
  citeNear: number;
  // 6. Repairs and discards.
  repaired: number;
  discarded: number;
  verdicts: number;
  // Not among the six, but needed to read them.
  flagsOnUnlabelledLines: number;
}

export const emptyScore = (): Scored => ({
  runs: 0,
  flagged: 0,
  trueGaps: 0,
  hits: 0,
  misses: [],
  falseAlarms: [],
  kindMatches: 0,
  claimsFlagged: 0,
  trueClaims: 0,
  claimHits: 0,
  cited: 0,
  citeExact: 0,
  citeNear: 0,
  repaired: 0,
  discarded: 0,
  verdicts: 0,
  flagsOnUnlabelledLines: 0,
});

const FLAG_KINDS: VerdictKind[] = ["contradicts", "partial", "missing"];
const KIND_OF: Record<LabelStatus, VerdictKind | null> = {
  contradicted: "contradicts",
  partial: "partial",
  missing: "missing",
  covered: null,
};

const isFlag = (kind: VerdictKind): boolean => FLAG_KINDS.includes(kind);

/** Throws when a label points at a line that does not exist: a wrong label must not score quietly. */
function assertLabelFits(label: Label, result: AnalysisResult): void {
  const notesLines = result.units.n.length;
  const transcriptLines = result.units.t.length;
  for (const line of label.notes) {
    if (!Number.isInteger(line.n) || line.n < 1 || line.n > notesLines) {
      throw new Error(`${label.id}: label cites notes line ${line.n}, but the notes have ${notesLines} lines`);
    }
    for (const t of line.t ?? []) {
      if (!Number.isInteger(t) || t < 1 || t > transcriptLines) {
        throw new Error(`${label.id}: label cites transcript line ${t}, but the transcript has ${transcriptLines} lines`);
      }
    }
  }
  for (const claim of label.claims) {
    if (!Number.isInteger(claim.t) || claim.t < 1 || claim.t > transcriptLines) {
      throw new Error(`${label.id}: label claims transcript line ${claim.t}, but the transcript has ${transcriptLines} lines`);
    }
  }
}

/** Scores one run of one explanation. */
export function scoreRun(label: Label, result: AnalysisResult): Scored {
  assertLabelFits(label, result);
  const score = emptyScore();
  score.runs = 1;
  score.verdicts = result.verdicts.length;
  score.discarded = result.dropped.length;
  score.repaired = result.meta.repair === "none" ? 0 : 1;

  const line = (n: number) => n - 1; // labels count from 1, units from 0
  const labelled = new Set(label.notes.map((entry) => entry.n));

  // Verdicts by the notes line they cite.
  const flagsOn = new Map<number, VerdictKind[]>();
  const saidOn = new Map<number, number[]>(); // notes line -> transcript lines cited against it
  for (const verdict of result.verdicts) {
    const n = verdict.noteQuote?.unit;
    if (n == null) continue;
    if (!labelled.has(n + 1)) {
      if (isFlag(verdict.kind)) score.flagsOnUnlabelledLines += 1;
      continue;
    }
    if (isFlag(verdict.kind)) flagsOn.set(n, [...(flagsOn.get(n) ?? []), verdict.kind]);
    const t = verdict.transcriptQuote?.unit;
    if (t != null) saidOn.set(n, [...(saidOn.get(n) ?? []), t]);
  }

  for (const entry of label.notes) {
    const n = line(entry.n);
    const kinds = flagsOn.get(n) ?? [];
    const isGap = entry.status !== "covered";
    if (kinds.length > 0) score.flagged += 1;
    if (isGap) score.trueGaps += 1;

    if (isGap && kinds.length === 0) {
      score.misses.push({ id: label.id, n: entry.n, status: entry.status, silent: !saidOn.has(n) });
      continue;
    }
    if (!isGap) {
      if (kinds.length > 0) score.falseAlarms.push({ id: label.id, n: entry.n, kinds });
      continue;
    }

    // Located right. Now: typed right, and did it point at the line the labeler listed?
    score.hits += 1;
    const expected = KIND_OF[entry.status];
    if (expected && kinds.includes(expected)) score.kindMatches += 1;
    const cited = saidOn.get(n) ?? [];
    if (cited.length === 0) continue; // a "missing" flag carries no transcript side
    const listed = (entry.t ?? []).map(line);
    if (listed.length === 0) continue;
    score.cited += 1;
    if (cited.some((t) => listed.includes(t))) score.citeExact += 1;
    if (cited.some((t) => listed.some((l) => Math.abs(l - t) <= 1))) score.citeNear += 1;
  }

  const trueClaims = new Set(label.claims.map((claim) => line(claim.t)));
  const predictedClaims = new Set(
    result.verdicts.filter((v) => v.kind === "not_in_notes" && v.transcriptQuote?.unit != null).map((v) => v.transcriptQuote!.unit!),
  );
  score.trueClaims = trueClaims.size;
  score.claimsFlagged = predictedClaims.size;
  for (const t of predictedClaims) if (trueClaims.has(t)) score.claimHits += 1;

  return score;
}

/** Adds scored runs together. */
export function addScores(...parts: Scored[]): Scored {
  const total = emptyScore();
  for (const part of parts) {
    for (const key of Object.keys(total) as (keyof Scored)[]) {
      const mine = total[key];
      const theirs = part[key];
      if (typeof mine === "number" && typeof theirs === "number") total[key] = (mine + theirs) as never;
      else if (Array.isArray(mine) && Array.isArray(theirs)) total[key] = [...mine, ...theirs] as never;
    }
  }
  return total;
}

const share = (part: number, whole: number): string => (whole === 0 ? "n/a" : `${Math.round((100 * part) / whole)}%`);

/** The protocol's six numbers, each with its raw counts beside it. */
export function report(score: Scored): string[] {
  const lines = [
    `${score.runs} graded runs, ${score.verdicts} verdicts kept in all`,
    `1. Gap flags on notes lines: precision ${share(score.hits, score.flagged)} (${score.hits}/${score.flagged}), recall ${share(score.hits, score.trueGaps)} (${score.hits}/${score.trueGaps})`,
    `2. Misses ${score.misses.length} (${score.misses.filter((m) => m.silent).length} with no verdict on the line at all), false alarms ${score.falseAlarms.length}`,
    `3. Kind agreement among located flags: ${share(score.kindMatches, score.hits)} (${score.kindMatches}/${score.hits})`,
    `4. not_in_notes claims: precision ${share(score.claimHits, score.claimsFlagged)} (${score.claimHits}/${score.claimsFlagged}), recall ${share(score.claimHits, score.trueClaims)} (${score.claimHits}/${score.trueClaims})`,
    `5. Transcript citation among located, two-sided flags: exact ${share(score.citeExact, score.cited)} (${score.citeExact}/${score.cited}), within one line ${share(score.citeNear, score.cited)} (${score.citeNear}/${score.cited})`,
    `6. Runs that needed the repair call: ${score.repaired}/${score.runs}. Verdicts discarded for citations that could not be verified: ${score.discarded}`,
  ];
  if (score.flagsOnUnlabelledLines > 0) {
    lines.push(`   (${score.flagsOnUnlabelledLines} flags fell on lines the labeler skipped, such as titles; not scored)`);
  }
  return lines;
}
