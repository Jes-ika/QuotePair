import { describe, expect, it } from "vitest";
import { analyzeExplanation } from "./analyze";
import { MockChatModel } from "./mock-model";
import { lineProgress, lineStatus } from "./progress";
import { SAMPLE_TRANSCRIPT, SEED_TOPICS } from "./seed-topics";
import type { AnalysisResult, Session } from "./types";
import type { VerifiedVerdict } from "./verdicts";

const NOTES = SEED_TOPICS[0]!.notes;

async function mockResult(): Promise<AnalysisResult> {
  return analyzeExplanation(
    { topicTitle: "Photosynthesis", transcript: SAMPLE_TRANSCRIPT, notes: NOTES },
    new MockChatModel(),
  );
}

const session = (id: string, createdAt: number, analysis: AnalysisResult): Session => ({
  id,
  topicId: "topic",
  createdAt,
  inputMode: "typed",
  transcriptOriginal: SAMPLE_TRANSCRIPT,
  transcript: SAMPLE_TRANSCRIPT,
  analysis,
  disagreements: [],
});

/** The same check with some verdicts re-graded, the way a later explanation would be. */
const regrade = (result: AnalysisResult, changes: Record<number, VerifiedVerdict["kind"]>): AnalysisResult => ({
  ...result,
  verdicts: result.verdicts.map((verdict) => {
    const line = verdict.noteQuote?.unit;
    return line != null && changes[line] ? { ...verdict, kind: changes[line]! } : verdict;
  }),
});

describe("lineProgress", () => {
  it("gives every notes line one status per check, and shows what improved", async () => {
    // Line 0 is the title (no verdict); 1 contradicts; 4 partial; 5 and 6 missing.
    const first = await mockResult();
    const later = regrade(first, { 1: "covered", 5: "covered" });

    const progress = lineProgress([session("b", 200, later), session("a", 100, first)], NOTES);
    expect(progress).not.toBeNull();
    expect(progress!.at).toEqual([100, 200]);
    expect(progress!.againstOlderNotes).toBe(0);
    expect(progress!.lines[0]!.statuses).toEqual([null, null]);
    expect(progress!.lines[1]!.statuses).toEqual(["contradicts", "covered"]);
    expect(progress!.lines[4]!.statuses).toEqual(["partial", "partial"]);
    expect(progress!.lines[5]!.statuses).toEqual(["missing", "covered"]);
    expect(progress!.lines[6]!.statuses).toEqual(["missing", "missing"]);
  });

  it("leaves out checks that were graded against an older version of the notes", async () => {
    const first = await mockResult();
    const stale: AnalysisResult = { ...first, units: { ...first.units, n: ["Older line of notes"] } };
    const middle = await mockResult();
    const latest = regrade(middle, { 1: "covered" });

    const progress = lineProgress(
      [session("c", 300, latest), session("b", 200, middle), session("a", 100, stale)],
      NOTES,
    );
    expect(progress!.at).toEqual([200, 300]);
    expect(progress!.againstOlderNotes).toBe(1);
  });

  it("returns null with fewer than two usable checks", async () => {
    const result = await mockResult();
    expect(lineProgress([], NOTES)).toBeNull();
    expect(lineProgress([session("only", 100, result)], NOTES)).toBeNull();
    // Even with several checks, if only the newest matches the current notes.
    const stale: AnalysisResult = { ...result, units: { ...result.units, n: ["Older line"] } };
    expect(lineProgress([session("b", 200, result), session("a", 100, stale)], NOTES)).toBeNull();
  });
});

describe("lineStatus", () => {
  it("keeps the worst verdict when one line carries several", async () => {
    const result = await mockResult();
    const [partialLine] = result.verdicts.filter((verdict) => verdict.kind === "partial");
    const alsoWrong: VerifiedVerdict = { ...partialLine!, kind: "contradicts" };
    expect(lineStatus({ ...result, verdicts: [...result.verdicts, alsoWrong] }, partialLine!.noteQuote!.unit!)).toBe(
      "contradicts",
    );
  });

  it("ignores not_in_notes verdicts, which hang off the transcript", async () => {
    const result = await mockResult();
    const [verdict] = result.verdicts;
    const stray: VerifiedVerdict = { ...verdict!, kind: "not_in_notes", noteQuote: null };
    expect(lineStatus({ ...result, verdicts: [stray] }, verdict!.noteQuote!.unit!)).toBeNull();
  });
});
