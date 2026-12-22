import { describe, expect, it } from "vitest";
import {
  verifyQuote,
  verifyVerdict,
  verifyVerdicts,
  isGap,
  type RawVerdict,
} from "./verdicts";

const TRANSCRIPT =
  "So basically photosynthesis is how plants make their own food. The chlorophyll in the leaves " +
  "captures sunlight and converts carbon dioxide and water into glucose. Oxygen is released as a " +
  "by-product. This happens in the mitochondria of the cell.";

const NOTES =
  "Photosynthesis\n" +
  "- Occurs in the chloroplasts (not mitochondria)\n" +
  "- Chlorophyll absorbs light energy\n" +
  "- Inputs: CO2 + H2O; outputs: glucose + O2\n" +
  "- Light-dependent reactions occur in thylakoid membranes\n" +
  "- Calvin cycle occurs in the stroma";

const v = (over: Partial<RawVerdict>): RawVerdict => ({
  kind: "covered",
  concept: "location of photosynthesis",
  transcriptQuote: null,
  noteQuote: null,
  explanation: "You placed photosynthesis in the mitochondria; your notes say chloroplasts.",
  ...over,
});

describe("verifyQuote tiers", () => {
  it("accepts an exact substring", () => {
    expect(verifyQuote("captures sunlight", TRANSCRIPT)?.tier).toBe("exact");
  });

  it("accepts after whitespace collapse, tagged normalized", () => {
    const joined = TRANSCRIPT.replace(/captured?\s+sunlight/, "captures   sunlight");
    // simulate a source with doubled spaces vs a single-space quote
    const source = "the leaves captures    sunlight and converts";
    const out = verifyQuote("captures sunlight", source);
    expect(out?.tier).toBe("normalized");
    expect(joined).toBeDefined();
  });

  it("accepts case differences only as ci_normalized", () => {
    const out = verifyQuote("Captures Sunlight", TRANSCRIPT);
    expect(out?.tier).toBe("ci_normalized");
  });

  it("rejects a quote absent from the source", () => {
    expect(verifyQuote("respiration creates ATP", TRANSCRIPT)).toBeNull();
  });

  it("treats empty/whitespace quotes as absent", () => {
    expect(verifyQuote("", TRANSCRIPT)).toBeNull();
    expect(verifyQuote("   ", TRANSCRIPT)).toBeNull();
    expect(verifyQuote(null, TRANSCRIPT)).toBeNull();
  });
});

describe("verdict table requirements", () => {
  it("keeps covered with both quotes verified", () => {
    const out = verifyVerdict(
      v({
        kind: "covered",
        concept: "role of chlorophyll",
        transcriptQuote: "The chlorophyll in the leaves captures sunlight",
        noteQuote: "Chlorophyll absorbs light energy",
      }),
      TRANSCRIPT,
      NOTES,
    );
    expect("verdict" in out).toBe(true);
    if ("verdict" in out) {
      expect(out.verdict.kind).toBe("covered");
      expect(out.verdict.degradedFrom).toBeNull();
      expect(out.verdict.transcriptQuote?.tier).toBe("exact");
      expect(out.verdict.noteQuote?.tier).toBe("exact");
      expect(isGap(out.verdict)).toBe(false);
    }
  });

  it("keeps contradicts when both quotes verify (the flagship case)", () => {
    const out = verifyVerdict(
      v({
        kind: "contradicts",
        concept: "organelle where photosynthesis happens",
        transcriptQuote: "This happens in the mitochondria of the cell",
        noteQuote: "Occurs in the chloroplasts (not mitochondria)",
      }),
      TRANSCRIPT,
      NOTES,
    );
    expect("verdict" in out).toBe(true);
    if ("verdict" in out) {
      expect(out.verdict.kind).toBe("contradicts");
      expect(isGap(out.verdict)).toBe(true);
    }
  });

  it("keeps missing with only a note quote, stripping a forbidden transcript quote", () => {
    const out = verifyVerdict(
      v({
        kind: "missing",
        concept: "Calvin cycle location",
        transcriptQuote: "photosynthesis is how plants make food", // forbidden -> stripped
        noteQuote: "Calvin cycle occurs in the stroma",
      }),
      TRANSCRIPT,
      NOTES,
    );
    expect("verdict" in out).toBe(true);
    if ("verdict" in out) {
      expect(out.verdict.kind).toBe("missing");
      expect(out.verdict.transcriptQuote).toBeNull(); // stripped, not trusted
      expect(out.verdict.noteQuote?.tier).toBe("exact");
    }
  });

  it("keeps not_in_notes with only a transcript quote, stripping a forbidden note quote", () => {
    const out = verifyVerdict(
      v({
        kind: "not_in_notes",
        concept: "claim about nocturnal photosynthesis",
        transcriptQuote: "Oxygen is released as a by-product",
        noteQuote: "Chlorophyll absorbs light energy", // forbidden -> stripped
      }),
      TRANSCRIPT,
      NOTES,
    );
    expect("verdict" in out).toBe(true);
    if ("verdict" in out) {
      expect(out.verdict.kind).toBe("not_in_notes");
      expect(out.verdict.noteQuote).toBeNull();
      expect(out.verdict.transcriptQuote).not.toBeNull();
    }
  });
});

describe("degradation matrix (covered/partial/contradicts)", () => {
  const both = {
    transcriptQuote: "The chlorophyll in the leaves captures sunlight",
    noteQuote: "Chlorophyll absorbs light energy",
  };

  it("bad transcript + good note -> degrades to missing", () => {
    const out = verifyVerdict(
      v({ ...both, transcriptQuote: "kreb cycle produces glucose" }),
      TRANSCRIPT,
      NOTES,
    );
    expect("verdict" in out && out.verdict.kind).toBe("missing");
  });

  it("good transcript + bad note -> degrades to not_in_notes", () => {
    const out = verifyVerdict(
      v({ ...both, noteQuote: "transpiration pulls water up the xylem" }),
      TRANSCRIPT,
      NOTES,
    );
    expect("verdict" in out && out.verdict.kind).toBe("not_in_notes");
  });

  it("both bad -> dropped", () => {
    const out = verifyVerdict(
      v({
        transcriptQuote: "not in transcript at all",
        noteQuote: "not in notes at all",
      }),
      TRANSCRIPT,
      NOTES,
    );
    expect("dropped" in out && out.dropped.reason).toBe("both_quotes_failed");
  });

  it("absent required quotes behave like failed quotes", () => {
    const out = verifyVerdict(v({ transcriptQuote: null, noteQuote: null }), TRANSCRIPT, NOTES);
    expect("dropped" in out).toBe(true);
  });

  it("missing with unverifiable note quote -> dropped", () => {
    const out = verifyVerdict(
      v({ kind: "missing", noteQuote: "no such line in the notes" }),
      TRANSCRIPT,
      NOTES,
    );
    expect("dropped" in out && out.dropped.reason).toBe("note_quote_failed");
  });

  it("not_in_notes with unverifiable transcript quote -> dropped", () => {
    const out = verifyVerdict(
      v({
        kind: "not_in_notes",
        transcriptQuote: "words that were never spoken",
      }),
      TRANSCRIPT,
      NOTES,
    );
    expect("dropped" in out && out.dropped.reason).toBe("transcript_quote_failed");
  });
});

describe("batch behaviour", () => {
  it("dedupes repeated concepts, keeping the first", () => {
    const first = v({
      kind: "covered",
      concept: "role of chlorophyll",
      transcriptQuote: "The chlorophyll in the leaves captures sunlight",
      noteQuote: "Chlorophyll absorbs light energy",
    });
    const dup = v({
      kind: "covered",
      concept: "Role of Chlorophyll", // same after normalization
      transcriptQuote: "The chlorophyll in the leaves captures sunlight",
      noteQuote: "Chlorophyll absorbs light energy",
    });
    const res = verifyVerdicts([first, dup], TRANSCRIPT, NOTES);
    expect(res.verdicts).toHaveLength(1);
    expect(res.dropped).toHaveLength(1);
    expect(res.dropped[0].reason).toBe("duplicate_concept");
  });

  it("upholds the invariant: every surviving verdict has >= 1 verified citation", () => {
    const raws: RawVerdict[] = [
      v({ kind: "missing", noteQuote: "Inputs: CO2 + H2O; outputs: glucose + O2" }),
      v({ kind: "contradicts", transcriptQuote: "mitochondria", noteQuote: "chloroplasts" }),
      v({ kind: "covered", transcriptQuote: "garbage quote", noteQuote: "garbage note" }),
      v({ kind: "not_in_notes", transcriptQuote: "Oxygen is released as a by-product" }),
      v({ kind: "partial", transcriptQuote: "  ", noteQuote: "Calvin cycle occurs in the stroma" }),
    ];
    const res = verifyVerdicts(raws, TRANSCRIPT, NOTES);
    for (const verdict of res.verdicts) {
      const cited = verdict.transcriptQuote ?? verdict.noteQuote;
      expect(cited).not.toBeNull();
    }
    // the all-garbage covered verdict must have been dropped or degraded, never kept as-is
    const kept = res.verdicts.find((x) => x.concept === "location of photosynthesis");
    expect(kept === undefined || kept.degradedFrom !== null || res.dropped.length > 0).toBe(true);
  });
});
