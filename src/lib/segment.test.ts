import { describe, expect, it } from "vitest";
import { countWords, joinUnits, segmentText } from "./segment";

const texts = (src: string, maxWords?: number) =>
  segmentText(src, maxWords ? { maxWords } : {}).map((u) => u.text);

describe("segmentText — notes", () => {
  const NOTES = [
    "# Photosynthesis",
    "",
    "- Occurs in the chloroplasts (not mitochondria)",
    "* **Chlorophyll** absorbs light energy",
    "1. Light-dependent reactions occur in thylakoid membranes",
    "2) The Calvin cycle occurs in the stroma",
    "> Inputs: CO2 + H2O; outputs: glucose + O2",
    "- See [light reactions](https://example.org) for detail",
    "- Stores glucose as *starch*; `respiration` releases energy",
  ].join("\n");

  it("makes one unit per non-empty line and numbers them in order", () => {
    const units = segmentText(NOTES);
    expect(units).toHaveLength(8);
    expect(units.map((u) => u.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(units[0]!.text).toBe("Photosynthesis");
  });

  it("strips bullets, numbers, headings, blockquotes, emphasis and links", () => {
    const t = texts(NOTES);
    expect(t[1]).toBe("Occurs in the chloroplasts (not mitochondria)");
    expect(t[2]).toBe("Chlorophyll absorbs light energy");
    expect(t[3]).toBe("Light-dependent reactions occur in thylakoid membranes");
    expect(t[4]).toBe("The Calvin cycle occurs in the stroma");
    expect(t[5]).toBe("Inputs: CO2 + H2O; outputs: glucose + O2");
    expect(t[6]).toBe("See light reactions for detail");
    expect(t[7]).toBe("Stores glucose as starch; respiration releases energy");
  });

  it("leaves chemistry and decimals alone", () => {
    expect(texts("Inputs: CO2 + H2O; pH is 7.4 and 3.5 g is used")).toEqual([
      "Inputs: CO2 + H2O; pH is 7.4 and 3.5 g is used",
    ]);
  });

  it("splits sentences on one line into separate units", () => {
    expect(texts("Paging uses fixed sizes. Segmentation uses variable sizes! Agreed?")).toEqual([
      "Paging uses fixed sizes.",
      "Segmentation uses variable sizes!",
      "Agreed?",
    ]);
  });

  it("does not split on abbreviations or initials", () => {
    expect(texts("See Fig. 3 and e.g. the tables by A. Turing (cf. p. 4). Next one.")).toEqual([
      "See Fig. 3 and e.g. the tables by A. Turing (cf. p. 4).",
      "Next one.",
    ]);
  });

  it("keeps closing quotes and brackets with the sentence before them", () => {
    expect(texts('He said "it is O(1)." Then left.')).toEqual(['He said "it is O(1)."', "Then left."]);
  });

  it("ends a sentence after a lone small letter, as technical text does", () => {
    expect(texts("It grows with the input size n. The loop runs once. Then it stops.")).toEqual([
      "It grows with the input size n.",
      "The loop runs once.",
      "Then it stops.",
    ]);
    expect(texts("That gives O(n). Each level halves the problem.")).toEqual(["That gives O(n).", "Each level halves the problem."]);
  });

  it("cuts a long run-on sentence at a sentence end, even after a lone capital", () => {
    // 14 + 20 words. The only comma comes late, and a lone capital may be an initial.
    const runOn =
      "An algorithm that is twice as fast still has exactly the same big O. Usually we look at the average case, " +
      "because that is what matters in practice and what people expect to see.";
    expect(texts(runOn, 28)).toEqual([
      "An algorithm that is twice as fast still has exactly the same big O.",
      "Usually we look at the average case, because that is what matters in practice and what people expect to see.",
    ]);
  });

  it("prefers a sentence end even when the hard cut would leave only a sliver", () => {
    // 31 words. Cutting at 28 would leave three words, which used to be folded back in.
    const runOn =
      "Big-O cares a lot about constant factors, so an algorithm that's twice as fast has a different O. " +
      "Usually we look at the average case, because that's what matters in practice.";
    expect(texts(runOn, 28)).toEqual([
      "Big-O cares a lot about constant factors, so an algorithm that's twice as fast has a different O.",
      "Usually we look at the average case, because that's what matters in practice.",
    ]);
  });

  it("cuts long sentences into word-bounded pieces, folding short tails", () => {
    const long = Array.from({ length: 65 }, (_, i) => `w${i + 1}`).join(" ");
    const pieces = texts(long, 28);
    expect(pieces.length).toBeGreaterThanOrEqual(2);
    for (const p of pieces) expect(countWords(p)).toBeLessThanOrEqual(28 + 4);
    expect(pieces.join(" ")).toBe(long);
  });

  it("prefers to cut after a comma when one falls late in the piece", () => {
    const words = Array.from({ length: 60 }, (_, i) => `w${i + 1}`);
    words[25] = "w26,";
    const pieces = texts(words.join(" "), 28);
    expect(pieces[0]).toBe(words.slice(0, 26).join(" "));
  });

  it("joins back to a text in which every unit is findable", () => {
    const units = segmentText(NOTES);
    const joined = joinUnits(units);
    for (const u of units) expect(joined.includes(u.text)).toBe(true);
  });

  it("handles CRLF, tabs and runs of spaces", () => {
    expect(texts("a\tb   c\r\n\r\nd e")).toEqual(["a b c", "d e"]);
  });
});

describe("segmentText — unpunctuated speech", () => {
  it("cuts a punctuation-free transcript at the word limit", () => {
    const speech = Array.from({ length: 50 }, (_, i) => `word${i + 1}`).join(" ");
    const pieces = texts(speech);
    expect(pieces).toHaveLength(2);
    expect(countWords(pieces[0]!)).toBe(28);
    expect(countWords(pieces[1]!)).toBe(22);
  });

  it("is deterministic", () => {
    const speech = "um so today I want to explain paging which is um a memory management thing that uses fixed size pages";
    expect(texts(speech, 8)).toEqual(texts(speech, 8));
  });
});

describe("countWords", () => {
  it("counts whitespace-separated words", () => {
    expect(countWords("")).toBe(0);
    expect(countWords("   ")).toBe(0);
    expect(countWords(" a  b\nc ")).toBe(3);
  });
});
