import { describe, expect, it } from "vitest";
import { modelVerdictSchema, resolveCitation, toRawVerdict } from "./anchors";

const SAID = [
  "Okay, so photosynthesis is basically how plants make their own food.",
  "Um, they take in carbon dioxide from the air and water from the soil, and using sunlight they convert those into glucose.",
  "I'm pretty sure all of this happens inside the mitochondria.",
];

const NOTED = [
  "Occurs in the chloroplasts, mainly in the mesophyll cells of the leaf",
  "Respiration, which releases energy from glucose, takes place in the mitochondria",
];

describe("resolveCitation", () => {
  it("returns the highlight when it is found on the cited line (1-based)", () => {
    const c = resolveCitation({ line: 3, highlight: "mitochondria" }, SAID);
    expect(c).toEqual({ quote: "mitochondria", unit: 2, scope: "phrase", tier: "exact" });
  });

  it("falls back to the whole cited line when there is no highlight", () => {
    const c = resolveCitation({ line: 1, highlight: null }, SAID);
    expect(c).toEqual({ quote: SAID[0], unit: 0, scope: "unit", tier: "exact" });
  });

  it("falls back to the whole cited line when the highlight is not on it", () => {
    const c = resolveCitation({ line: 1, highlight: "mitochondria" }, SAID);
    expect(c?.scope).toBe("unit");
    expect(c?.quote).toBe(SAID[0]);
  });

  it("locates a long highlight on its own when the line number is out of range", () => {
    const c = resolveCitation({ line: 99, highlight: "happens inside the mitochondria" }, SAID);
    expect(c).toEqual({ quote: "happens inside the mitochondria", unit: 2, scope: "phrase", tier: "exact" });
  });

  it("refuses to locate a short highlight without a line number", () => {
    expect(resolveCitation({ line: null, highlight: "the" }, SAID)).toBeNull();
    expect(resolveCitation({ line: 99, highlight: "the" }, SAID)).toBeNull();
  });

  it("fails when there is neither a usable line nor a highlight", () => {
    expect(resolveCitation({ line: null, highlight: null }, SAID)).toBeNull();
    expect(resolveCitation({ line: 0, highlight: null }, SAID)).toBeNull();
    expect(resolveCitation({ line: 99, highlight: "nowhere to be found at all" }, SAID)).toBeNull();
    expect(resolveCitation({ line: 1, highlight: null }, [])).toBeNull();
  });

  it("marks a highlight that only matches apart from case", () => {
    const c = resolveCitation({ line: 3, highlight: "Mitochondria" }, SAID);
    expect(c?.tier).toBe("ci_normalized");
    expect(c?.scope).toBe("phrase");
  });

  it("only takes the quote text from the source, never from the model", () => {
    const c = resolveCitation({ line: 3, highlight: "something the model invented" }, SAID);
    expect(c?.quote).toBe(SAID[2]);
    expect(c?.quote).not.toContain("invented");
  });
});

describe("modelVerdictSchema tolerance", () => {
  const base = { kind: "covered", concept: "x", explanation: "y" };

  it("accepts line numbers as numbers or digit strings", () => {
    expect(modelVerdictSchema.parse({ ...base, t: 4 }).t).toBe(4);
    expect(modelVerdictSchema.parse({ ...base, t: "4" }).t).toBe(4);
    expect(modelVerdictSchema.parse({ ...base, t: "t4" }).t).toBe(4);
    expect(modelVerdictSchema.parse({ ...base, n: null }).n).toBeNull();
    expect(modelVerdictSchema.parse({ ...base, n: "none" }).n).toBeNull();
  });

  it("normalises verdict kind spelling", () => {
    expect(modelVerdictSchema.parse({ ...base, kind: "not in notes" }).kind).toBe("not_in_notes");
    expect(modelVerdictSchema.parse({ ...base, kind: "Not-In-Notes" }).kind).toBe("not_in_notes");
    expect(modelVerdictSchema.safeParse({ ...base, kind: "brilliant" }).success).toBe(false);
  });

  it("turns blank text fields into null", () => {
    const parsed = modelVerdictSchema.parse({ ...base, tHighlight: "  ", drillPrompt: "" });
    expect(parsed.tHighlight).toBeNull();
    expect(parsed.drillPrompt).toBeNull();
  });
});

describe("toRawVerdict", () => {
  it("carries the resolved quotes and their line numbers", () => {
    const item = modelVerdictSchema.parse({
      kind: "contradicts",
      concept: "Where it happens",
      t: 3,
      tHighlight: "mitochondria",
      n: 1,
      nHighlight: "chloroplasts",
      explanation: "You said mitochondria; your notes say chloroplasts.",
    });
    const { raw, t, n } = toRawVerdict(item, SAID, NOTED);
    expect(t?.unit).toBe(2);
    expect(n?.unit).toBe(0);
    expect(raw.transcriptQuote).toBe("mitochondria");
    expect(raw.noteQuote).toBe("chloroplasts");
    expect(raw.transcriptScope).toBe("phrase");
    expect(raw.kind).toBe("contradicts");
  });

  it("leaves a missing verdict with no transcript side", () => {
    const item = modelVerdictSchema.parse({
      kind: "missing",
      concept: "Respiration",
      t: null,
      n: 2,
      explanation: "Your notes place respiration in the mitochondria.",
    });
    const { raw } = toRawVerdict(item, SAID, NOTED);
    expect(raw.transcriptQuote).toBeNull();
    expect(raw.transcriptUnit).toBeNull();
    expect(raw.noteUnit).toBe(1);
  });
});
