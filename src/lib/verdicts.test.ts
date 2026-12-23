import { describe, expect, it } from "vitest";
import { isGap, matchTier, verifyQuote, verifyVerdict, verifyVerdicts, type RawVerdict } from "./verdicts";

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

const SAID = "The chlorophyll in the leaves captures sunlight";
const NOTED = "Chlorophyll absorbs light energy";

describe("matchTier", () => {
  it("is exact for a byte-for-byte substring", () => {
    expect(matchTier("captures sunlight", TRANSCRIPT)).toBe("exact");
  });

  it("is normalized when only runs of whitespace differ", () => {
    expect(matchTier("captures sunlight", "the leaves captures    sunlight and converts")).toBe("normalized");
  });

  it("is ci_normalized when only case or curly quotes differ", () => {
    expect(matchTier("Captures Sunlight", TRANSCRIPT)).toBe("ci_normalized");
    expect(matchTier('"cell." This', '\u201ccell.\u201d This')).toBe("ci_normalized");
  });

  it("is null for a quote that is not in the source, or is empty", () => {
    expect(matchTier("respiration creates ATP", TRANSCRIPT)).toBeNull();
    expect(matchTier("", TRANSCRIPT)).toBeNull();
    expect(matchTier("   ", TRANSCRIPT)).toBeNull();
  });
});

describe("verifyQuote", () => {
  it("returns the quote with its tier and location", () => {
    expect(verifyQuote("captures sunlight", TRANSCRIPT, { unit: 3, scope: "phrase", context: "line" })).toEqual({
      text: "captures sunlight",
      tier: "exact",
      unit: 3,
      scope: "phrase",
      context: "line",
    });
  });

  it("defaults location fields when none are given", () => {
    expect(verifyQuote("captures sunlight", TRANSCRIPT)).toMatchObject({ unit: null, scope: "phrase", context: null });
  });

  it("is null for absent quotes", () => {
    expect(verifyQuote("", TRANSCRIPT)).toBeNull();
    expect(verifyQuote(null, TRANSCRIPT)).toBeNull();
    expect(verifyQuote("never said", TRANSCRIPT)).toBeNull();
  });
});

describe("verdict table requirements", () => {
  it("keeps covered with both quotes verified", () => {
    const out = verifyVerdict(v({ kind: "covered", concept: "role of chlorophyll", transcriptQuote: SAID, noteQuote: NOTED }), TRANSCRIPT, NOTES);
    expect("verdict" in out).toBe(true);
    if ("verdict" in out) {
      expect(out.verdict.kind).toBe("covered");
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
    expect("verdict" in out && out.verdict.kind).toBe("contradicts");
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
      expect(out.verdict.transcriptQuote).toBeNull();
      expect(out.verdict.noteQuote?.tier).toBe("exact");
      expect(isGap(out.verdict)).toBe(true);
    }
  });

  it("keeps not_in_notes with only a transcript quote, stripping a forbidden note quote", () => {
    const out = verifyVerdict(
      v({
        kind: "not_in_notes",
        concept: "claim about nocturnal photosynthesis",
        transcriptQuote: "Oxygen is released as a by-product",
        noteQuote: NOTED, // forbidden -> stripped
      }),
      TRANSCRIPT,
      NOTES,
    );
    expect("verdict" in out).toBe(true);
    if ("verdict" in out) {
      expect(out.verdict.kind).toBe("not_in_notes");
      expect(out.verdict.noteQuote).toBeNull();
      expect(out.verdict.transcriptQuote?.text).toBe("Oxygen is released as a by-product");
    }
  });

  it("drops a two-sided verdict when either required quote is missing or unverifiable", () => {
    const cases: [Partial<RawVerdict>, string][] = [
      [{ kind: "covered", transcriptQuote: "not in transcript", noteQuote: NOTED }, "transcript_quote_failed"],
      [{ kind: "partial", transcriptQuote: SAID, noteQuote: "not in notes" }, "note_quote_failed"],
      [{ kind: "contradicts", transcriptQuote: null, noteQuote: null }, "both_quotes_failed"],
      [{ kind: "contradicts", transcriptQuote: "", noteQuote: "" }, "both_quotes_failed"],
    ];
    for (const [over, reason] of cases) {
      const out = verifyVerdict(v(over), TRANSCRIPT, NOTES);
      expect(out, JSON.stringify(over)).toEqual({ dropped: { concept: "location of photosynthesis", originalKind: over.kind, reason } });
    }
  });

  it("never turns a verdict into a different kind to save it", () => {
    // A contradiction whose transcript line is missing must not become "missing":
    // the student clearly did address the idea.
    const out = verifyVerdict(v({ kind: "contradicts", transcriptQuote: "nowhere", noteQuote: NOTED }), TRANSCRIPT, NOTES);
    expect("verdict" in out).toBe(false);
  });

  it("drops missing with an unverifiable note quote, and not_in_notes with an unverifiable transcript quote", () => {
    expect(verifyVerdict(v({ kind: "missing", noteQuote: "no such line" }), TRANSCRIPT, NOTES)).toEqual({
      dropped: { concept: "location of photosynthesis", originalKind: "missing", reason: "note_quote_failed" },
    });
    expect(verifyVerdict(v({ kind: "not_in_notes", transcriptQuote: "never spoken" }), TRANSCRIPT, NOTES)).toEqual({
      dropped: { concept: "location of photosynthesis", originalKind: "not_in_notes", reason: "transcript_quote_failed" },
    });
  });

  it("drops a verdict with no concept or explanation", () => {
    expect(verifyVerdict(v({ kind: "missing", concept: "  ", noteQuote: NOTED }), TRANSCRIPT, NOTES)).toMatchObject({
      dropped: { reason: "empty" },
    });
    expect(verifyVerdict(v({ kind: "missing", explanation: "", noteQuote: NOTED }), TRANSCRIPT, NOTES)).toMatchObject({
      dropped: { reason: "empty" },
    });
  });

  it("carries the located line and scope into the verified quotes", () => {
    const out = verifyVerdict(
      v({ kind: "covered", transcriptQuote: SAID, noteQuote: NOTED, transcriptUnit: 4, transcriptScope: "phrase", noteUnit: 2, noteScope: "unit" }),
      TRANSCRIPT,
      NOTES,
    );
    expect("verdict" in out && out.verdict.transcriptQuote).toMatchObject({ unit: 4, scope: "phrase" });
    expect("verdict" in out && out.verdict.noteQuote).toMatchObject({ unit: 2, scope: "unit" });
  });
});

describe("batch behaviour", () => {
  const good = (over: Partial<RawVerdict> = {}): RawVerdict =>
    v({ kind: "covered", transcriptQuote: SAID, noteQuote: NOTED, transcriptUnit: 1, noteUnit: 1, ...over });

  it("dedupes repeated concepts, keeping the first", () => {
    const res = verifyVerdicts([good({ concept: "role of chlorophyll" }), good({ concept: "Role of Chlorophyll" })], TRANSCRIPT, NOTES);
    expect(res.verdicts).toHaveLength(1);
    expect(res.dropped).toEqual([{ concept: "Role of Chlorophyll", originalKind: "covered", reason: "duplicate_concept" }]);
  });

  it("dedupes the same kind on the same two lines under a different name", () => {
    const res = verifyVerdicts([good({ concept: "chlorophyll" }), good({ concept: "what chlorophyll does" })], TRANSCRIPT, NOTES);
    expect(res.verdicts.map((x) => x.concept)).toEqual(["chlorophyll"]);
    expect(res.dropped[0]?.reason).toBe("duplicate_anchor");
  });

  it("keeps different kinds on the same two lines, but drops the `covered` one", () => {
    const res = verifyVerdicts(
      [
        good({ concept: "looks fine" }),
        good({ kind: "contradicts", concept: "actually wrong" }),
        good({ kind: "partial", concept: "half right" }),
      ],
      TRANSCRIPT,
      NOTES,
    );
    expect(res.verdicts.map((x) => x.concept).sort()).toEqual(["actually wrong", "half right"]);
    expect(res.dropped).toEqual([{ concept: "looks fine", originalKind: "covered", reason: "superseded_by_flag" }]);
  });

  it("leaves `covered` alone when the flag is on other lines", () => {
    const res = verifyVerdicts(
      [good({ concept: "a" }), good({ kind: "contradicts", concept: "b", noteUnit: 5 })],
      TRANSCRIPT,
      NOTES,
    );
    expect(res.verdicts).toHaveLength(2);
  });

  it("on one notes line, keeps the flag and drops the reassurance when the grader sends both", () => {
    // Seen from the live grader: the light-reactions line came back "missing" and
    // "covered" at once, the latter for the one thing in it the student had said.
    const LINE = "Light-dependent reactions occur in thylakoid membranes";
    const said = "Oxygen is released as a by-product";
    const res = verifyVerdicts(
      [
        good({ concept: "oxygen", transcriptQuote: said, transcriptUnit: 2, noteQuote: LINE, noteUnit: 4 }),
        v({ kind: "missing", concept: "light reactions", noteQuote: LINE, noteUnit: 4 }),
      ],
      TRANSCRIPT,
      NOTES,
    );
    expect(res.verdicts.map((x) => x.kind)).toEqual(["missing"]);
    expect(res.dropped).toEqual([{ concept: "oxygen", originalKind: "covered", reason: "superseded_by_flag" }]);

    // With a transcript line cited against it, the line is not "missing" any more.
    const addressed = verifyVerdicts(
      [
        v({ kind: "missing", concept: "light reactions", noteQuote: LINE, noteUnit: 4 }),
        v({ kind: "partial", concept: "atp", transcriptQuote: said, transcriptUnit: 2, noteQuote: LINE, noteUnit: 4 }),
      ],
      TRANSCRIPT,
      NOTES,
    );
    expect(addressed.verdicts.map((x) => x.kind)).toEqual(["partial"]);
    expect(addressed.dropped.map((d) => [d.originalKind, d.reason])).toEqual([["missing", "superseded_by_flag"]]);
  });

  it("lets one notes line carry several `contradicts`, and keeps a `partial` next to them", () => {
    const line = (concept: string, kind: RawVerdict["kind"], said: string, unit: number): RawVerdict =>
      v({ kind, concept, transcriptQuote: said, transcriptUnit: unit, noteQuote: "chloroplasts", noteUnit: 1 });
    const res = verifyVerdicts(
      [
        line("it is in the mitochondria", "contradicts", "mitochondria", 3),
        line("it is in the nucleus", "contradicts", "Oxygen is released", 2),
        line("left out the mesophyll", "partial", "captures sunlight", 1),
        v({ kind: "missing", concept: "location", noteQuote: "chloroplasts", noteUnit: 1 }),
      ],
      TRANSCRIPT,
      NOTES,
    );
    expect(res.verdicts.map((x) => x.kind)).toEqual(["contradicts", "contradicts", "partial"]);
    expect(res.dropped).toEqual([{ concept: "location", originalKind: "missing", reason: "superseded_by_flag" }]);
  });

  it("upholds the invariant: every surviving verdict has every citation its kind requires", () => {
    const raws: RawVerdict[] = [
      v({ kind: "missing", concept: "inputs", noteQuote: "Inputs: CO2 + H2O; outputs: glucose + O2", noteUnit: 3 }),
      v({ kind: "contradicts", concept: "location", transcriptQuote: "mitochondria", noteQuote: "chloroplasts", transcriptUnit: 1, noteUnit: 1 }),
      v({ kind: "covered", concept: "fake", transcriptQuote: "garbage quote", noteQuote: "garbage note" }),
      v({ kind: "not_in_notes", concept: "by-product", transcriptQuote: "Oxygen is released as a by-product", transcriptUnit: 1 }),
      v({ kind: "partial", concept: "blank", transcriptQuote: "  ", noteQuote: "Calvin cycle occurs in the stroma" }),
    ];
    const res = verifyVerdicts(raws, TRANSCRIPT, NOTES);
    expect(res.verdicts.map((x) => x.kind)).toEqual(["missing", "contradicts", "not_in_notes"]);
    expect(res.dropped.map((d) => d.reason)).toEqual(["both_quotes_failed", "transcript_quote_failed"]);
    for (const verdict of res.verdicts) {
      const needsTranscript = verdict.kind !== "missing";
      const needsNote = verdict.kind !== "not_in_notes";
      expect(verdict.transcriptQuote !== null).toBe(needsTranscript);
      expect(verdict.noteQuote !== null).toBe(needsNote);
    }
  });
});
