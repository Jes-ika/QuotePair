import { describe, expect, it } from "vitest";
import { extractHotwords } from "./hotwords";
import { SEED_TOPICS } from "./seed-topics";

describe("extractHotwords", () => {
  it("picks acronyms, formulas and long words out of the sample notes", () => {
    const words = extractHotwords(SEED_TOPICS[0]!.notes).map((word) => word.toLowerCase());
    for (const expected of ["atp", "nadph", "co2", "h2o", "o2", "c6h12o6", "thylakoid", "photosynthesis", "chloroplasts"]) {
      expect(words, expected).toContain(expected);
    }
  });

  it("keeps names capitalised mid-sentence, in order of appearance", () => {
    expect(extractHotwords("The Calvin cycle fixes CO2. This happens in the stroma, as Friday's lecture explains.")).toEqual([
      "Calvin",
      "CO2",
      "Friday",
    ]);
  });

  it("ignores capitalisation at sentence starts but keeps long ordinary words", () => {
    expect(extractHotwords("Light reactions occur in membranes. The rate is limited by temperature.")).toEqual([
      "reactions",
      "membranes",
      "temperature",
    ]);
  });

  it("returns each word once, keeping its first spelling", () => {
    expect(extractHotwords("TCP handles TCP links over tcp nets")).toEqual(["TCP"]);
  });

  it("is capped", () => {
    const notes = Array.from({ length: 150 }, (_, i) => `wordnumber${i}xx`).join("\n");
    expect(extractHotwords(notes)).toHaveLength(100);
    expect(extractHotwords(notes, 5)).toHaveLength(5);
  });

  it("handles punctuation, dashes, hyphenated terms and empty input", () => {
    expect(extractHotwords("")).toEqual([]);
    expect(extractHotwords("   \n  ")).toEqual([]);
    expect(extractHotwords("(NADPH) is produced; 'thylakoid' membranes — see Big-O notation")).toEqual([
      "NADPH",
      "thylakoid",
      "membranes",
      "Big-O",
    ]);
  });

  it("treats the start of every line as a sentence start", () => {
    expect(extractHotwords("Occurs in the chloroplasts\nRespiration releases energy")).toEqual(["chloroplasts", "Respiration"]);
  });
});
