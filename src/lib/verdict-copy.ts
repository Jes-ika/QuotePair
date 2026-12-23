import type { AnalysisResult } from "./types";
import type { VerdictKind } from "./verdicts";

/** Words and colours for each verdict, in one place so every screen agrees. */

export type Tone = "ok" | "warn" | "bad" | "gap" | "maybe";

export interface VerdictCopy {
  label: string;
  tone: Tone;
  /** One line telling the student what this kind means. */
  line: string;
}

export const VERDICT_COPY: Record<VerdictKind, VerdictCopy> = {
  covered: { label: "Covered", tone: "ok", line: "Your notes back this up." },
  partial: { label: "Partly there", tone: "warn", line: "You addressed this but left something out." },
  contradicts: { label: "Contradicts your notes", tone: "bad", line: "This conflicts with what your notes say." },
  missing: { label: "Not mentioned", tone: "gap", line: "Your notes cover this. You didn't mention it." },
  not_in_notes: {
    label: "Not in your notes",
    tone: "maybe",
    line: "Your notes don't say either way. Check it against your source.",
  },
};

/** The order flags are shown in: most urgent first. */
export const FLAG_ORDER: VerdictKind[] = ["contradicts", "partial", "missing", "not_in_notes"];

export interface Counts {
  covered: number;
  /** Verdicts worth acting on. */
  flagged: number;
}

export function countsOf(result: Pick<AnalysisResult, "verdicts">): Counts {
  let covered = 0;
  let flagged = 0;
  for (const verdict of result.verdicts) {
    if (verdict.kind === "covered") covered += 1;
    else flagged += 1;
  }
  return { covered, flagged };
}

/** Verdicts sorted flags-first, most urgent kind first, keeping the model's order within a kind. */
export function sortForDisplay(result: Pick<AnalysisResult, "verdicts">) {
  const rank = (kind: VerdictKind): number => {
    const index = FLAG_ORDER.indexOf(kind);
    return index === -1 ? FLAG_ORDER.length : index;
  };
  return [...result.verdicts].sort((a, b) => rank(a.kind) - rank(b.kind));
}

/** Identifies one verdict across sessions, for the "I disagree" flag. */
export const verdictKey = (kind: VerdictKind, concept: string): string => `${kind}:${concept}`;

/** A stable, human-readable key for the model that did the checking. */
export const describeModel = (model: string): string => (model === "mock" ? "built-in demo grader" : model);
