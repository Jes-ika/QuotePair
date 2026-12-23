import { describe, expect, it } from "vitest";
import { analyzeExplanation } from "./analyze";
import { MockChatModel } from "./mock-model";
import { addScores, emptyScore, report, scoreRun, type Label } from "./score";
import { SAMPLE_TRANSCRIPT, SEED_TOPICS } from "./seed-topics";
import type { AnalysisResult } from "./types";
import type { VerifiedVerdict } from "./verdicts";

// The sample explanation labelled by hand against the seed notes. n1 is the title.
// t7 says "inside the mitochondria"; t6 says "oxygen is given off".
const SAMPLE_LABEL: Label = {
  id: "sample",
  labeledAt: "2026-12-24T00:00:00+05:30",
  labeler: "test",
  notes: [
    { n: 2, status: "contradicted", t: [7] },
    { n: 3, status: "covered", t: [3, 4] },
    { n: 4, status: "covered", t: [2] },
    { n: 5, status: "partial", t: [6] },
    { n: 6, status: "missing" },
    { n: 7, status: "missing" },
    { n: 8, status: "covered", t: [5] },
    { n: 9, status: "covered", t: [5] },
  ],
  claims: [],
};

async function mockResult(): Promise<AnalysisResult> {
  return analyzeExplanation(
    { topicTitle: "Photosynthesis", transcript: SAMPLE_TRANSCRIPT, notes: SEED_TOPICS[0]!.notes },
    new MockChatModel(),
  );
}

const onNoteLine = (result: AnalysisResult, n: number) => result.verdicts.filter((v) => v.noteQuote?.unit === n - 1);
const withKind = (verdict: VerifiedVerdict, kind: VerifiedVerdict["kind"]): VerifiedVerdict => ({ ...verdict, kind });
const withResult = (result: AnalysisResult, verdicts: VerifiedVerdict[]): AnalysisResult => ({ ...result, verdicts });

describe("scoreRun", () => {
  it("scores a perfect run: every gap found, typed right and cited to the line the label lists", async () => {
    const result = await mockResult();
    const score = scoreRun(SAMPLE_LABEL, result);
    expect(score).toMatchObject({
      flagged: 4,
      trueGaps: 4,
      hits: 4,
      misses: [],
      falseAlarms: [],
      kindMatches: 4,
      cited: 2,
      citeExact: 2,
      citeNear: 2,
      repaired: 0,
      discarded: 0,
      flagsOnUnlabelledLines: 0,
    });
    expect(report(score).slice(1, 4)).toEqual([
      "1. Gap flags on notes lines: precision 100% (4/4), recall 100% (4/4)",
      "2. Misses 0 (0 with no verdict on the line at all), false alarms 0",
      "3. Kind agreement among located flags: 100% (4/4)",
    ]);
  });

  it("counts a gap the grader said nothing about as a miss, and a flag on a covered line as a false alarm", async () => {
    const result = await mockResult();
    const calvin = onNoteLine(result, 6)[0]!;
    const starch = onNoteLine(result, 8)[0]!;
    const changed = withResult(
      result,
      result.verdicts.filter((v) => v !== calvin && v !== starch).concat(withKind(starch, "partial")),
    );

    const score = scoreRun(SAMPLE_LABEL, changed);
    expect(score.misses).toEqual([{ id: "sample", n: 6, status: "missing", silent: true }]);
    expect(score.falseAlarms).toEqual([{ id: "sample", n: 8, kinds: ["partial"] }]);
    expect(score).toMatchObject({ flagged: 4, trueGaps: 4, hits: 3 });
  });

  it("counts a right line with the wrong kind as located, but not as agreeing", async () => {
    const result = await mockResult();
    const location = onNoteLine(result, 2)[0]!;
    const score = scoreRun(SAMPLE_LABEL, withResult(result, result.verdicts.map((v) => (v === location ? withKind(v, "partial") : v))));
    expect(score).toMatchObject({ hits: 4, kindMatches: 3 });
  });

  it("scores the transcript citation exactly, then within one line", async () => {
    const result = await mockResult();
    const light = onNoteLine(result, 5)[0]!;
    // Cite t4 ("reflects the green light") where the label lists t6.
    const moved: VerifiedVerdict = {
      ...light,
      transcriptQuote: { ...light.transcriptQuote!, unit: 3, context: result.units.t[3]! },
    };
    const score = scoreRun(SAMPLE_LABEL, withResult(result, result.verdicts.map((v) => (v === light ? moved : v))));
    // The contradiction on n2 still cites t7 exactly; the flag on n5 cites t4, two lines off.
    expect(score).toMatchObject({ cited: 2, citeExact: 1, citeNear: 1 });
  });

  it("scores not_in_notes claims by transcript line", async () => {
    const result = await mockResult();
    const quoted = (text: string, unit: number): VerifiedVerdict["transcriptQuote"] => ({
      text,
      tier: "exact",
      unit,
      scope: "phrase",
      context: result.units.t[unit]!,
    });
    const claim: VerifiedVerdict = {
      kind: "not_in_notes",
      concept: "leaves look green",
      transcriptQuote: quoted("which is why leaves look green", 3),
      noteQuote: null,
      explanation: "x",
      drillPrompt: null,
    };
    const noise: VerifiedVerdict = { ...claim, concept: "made their own food", transcriptQuote: quoted("make their own food", 0) };
    const score = scoreRun({ ...SAMPLE_LABEL, claims: [{ t: 4 }] }, withResult(result, [...result.verdicts, claim, noise]));
    expect(score).toMatchObject({ claimsFlagged: 2, trueClaims: 1, claimHits: 1 });
  });

  it("does not score a line the labeler skipped, such as a title, but says when a flag fell there", async () => {
    const result = await mockResult();
    const onTitle: VerifiedVerdict = {
      kind: "covered",
      concept: "the topic",
      transcriptQuote: { text: "photosynthesis", tier: "ci_normalized", unit: 0, scope: "phrase", context: result.units.t[0]! },
      noteQuote: { text: "Photosynthesis", tier: "exact", unit: 0, scope: "unit", context: result.units.n[0]! },
      explanation: "x",
      drillPrompt: null,
    };    const coveredScore = scoreRun(SAMPLE_LABEL, withResult(result, [...result.verdicts, onTitle]));
    expect(coveredScore.flagsOnUnlabelledLines).toBe(0);

    const flaggedScore = scoreRun(SAMPLE_LABEL, withResult(result, [...result.verdicts, withKind(onTitle, "missing")]));
    expect(flaggedScore.flagsOnUnlabelledLines).toBe(1);
    expect(flaggedScore).toMatchObject({ flagged: 4, trueGaps: 4 });
    expect(report(flaggedScore).at(-1)).toContain("1 flags fell on lines the labeler skipped");
  });

  it("counts the repair call and every discarded verdict", async () => {
    const result = await mockResult();
    const score = scoreRun(SAMPLE_LABEL, { ...result, dropped: result.dropped.concat([result.dropped[0] ?? { concept: "x", originalKind: "missing", reason: "empty" }]), meta: { ...result.meta, repair: "citations" } });
    expect(score).toMatchObject({ repaired: 1, discarded: 1, runs: 1 });
  });

  it("refuses a label that points at a line which does not exist", async () => {
    const result = await mockResult();
    expect(() => scoreRun({ ...SAMPLE_LABEL, notes: [{ n: 99, status: "missing" }] }, result)).toThrow(/notes line 99/);
    expect(() => scoreRun({ ...SAMPLE_LABEL, notes: [{ n: 2, status: "covered", t: [40] }] }, result)).toThrow(/transcript line 40/);
    expect(() => scoreRun({ ...SAMPLE_LABEL, claims: [{ t: 0 }] }, result)).toThrow(/transcript line 0/);
  });
});

describe("addScores and report", () => {
  it("adds runs and keeps every miss and false alarm", () => {
    const a = emptyScore();
    a.flagged = 3;
    a.hits = 2;
    a.misses.push({ id: "a", n: 3, status: "missing", silent: false });
    const b = emptyScore();
    b.flagged = 1;
    b.hits = 1;
    b.falseAlarms.push({ id: "b", n: 4, kinds: ["partial"] });

    const total = addScores(a, b);
    expect(total).toMatchObject({ flagged: 4, hits: 3 });
    expect(total.misses).toHaveLength(1);
    expect(total.falseAlarms).toHaveLength(1);
    expect(report(total)[1]).toBe("1. Gap flags on notes lines: precision 75% (3/4), recall n/a (3/0)");
  });
});
