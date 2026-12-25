import { segmentText } from "./segment";
import type { Session } from "./types";
import type { VerdictKind } from "./verdicts";

/**
 * How each line of the notes has fared across checks: the "one line, one
 * verdict" rule means every check gives every notes line a status, so a row of
 * statuses shows what the student fixed and what slipped.
 *
 * Only checks made against the current notes count. Notes can be edited, and a
 * line 5 from an old version has nothing to do with line 5 now, so the timeline
 * stops at the most recent edit.
 */

/** Worst-first, for the rare line carrying several verdicts in one check. */
const SEVERITY: Partial<Record<VerdictKind, number>> = {
  covered: 0,
  missing: 1,
  partial: 2,
  contradicts: 3,
};

export interface TopicProgress {
  /** When each counted check happened, oldest first. */
  at: number[];
  /** How many older checks were graded against an earlier version of the notes. */
  againstOlderNotes: number;
  /** One row per notes line: the line, then one status per counted check. */
  lines: { text: string; statuses: (VerdictKind | null)[] }[];
}

/** The status one check gave one notes line, or null when the line got no verdict. */
export function lineStatus(analysis: Session["analysis"], line: number): VerdictKind | null {
  if (!analysis) return null;
  let worst: { kind: VerdictKind; severity: number } | null = null;
  for (const verdict of analysis.verdicts) {
    if (verdict.noteQuote?.unit !== line) continue;
    const severity = SEVERITY[verdict.kind];
    if (severity === undefined) continue; // not_in_notes hangs off the transcript, not a notes line
    if (!worst || severity > worst.severity) worst = { kind: verdict.kind, severity };
  }
  return worst?.kind ?? null;
}

/**
 * The timeline for one topic, or null while there is nothing to compare:
 * fewer than two checks against the current notes.
 */
export function lineProgress(sessions: Session[], notes: string): TopicProgress | null {
  const analysed = sessions
    .filter((session) => session.analysis)
    .sort((a, b) => a.createdAt - b.createdAt);
  const current = segmentText(notes)
    .map((unit) => unit.text)
    .join("\n");

  // Count backwards from the newest check while it was graded against these notes.
  let counted = 0;
  while (counted < analysed.length) {
    const session = analysed[analysed.length - 1 - counted]!;
    if (session.analysis!.units.n.join("\n") !== current) break;
    counted += 1;
  }
  if (counted < 2) return null;

  const included = analysed.slice(analysed.length - counted);
  const units = segmentText(notes).map((unit) => unit.text);
  return {
    at: included.map((session) => session.createdAt),
    againstOlderNotes: analysed.length - counted,
    lines: units.map((text, line) => ({
      text,
      statuses: included.map((session) => lineStatus(session.analysis, line)),
    })),
  };
}
