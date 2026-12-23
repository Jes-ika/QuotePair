import { describe, expect, it } from "vitest";
import type { VerifiedVerdict } from "./verdicts";
import { countsOf, tallyOf } from "./verdict-copy";

const verdict = (kind: VerifiedVerdict["kind"]): VerifiedVerdict => ({
  kind,
  concept: kind,
  transcriptQuote: null,
  noteQuote: null,
  explanation: "",
  drillPrompt: null,
});

describe("countsOf and tallyOf", () => {
  it("count every verdict once, by kind", () => {
    const counts = countsOf({ verdicts: [verdict("covered"), verdict("covered"), verdict("partial"), verdict("missing")] });
    expect(counts).toMatchObject({ covered: 2, flagged: 2, byKind: { covered: 2, partial: 1, missing: 1, contradicts: 0, not_in_notes: 0 } });
  });

  it("name each kind on the first line, most urgent first, and skip the empty ones", () => {
    const counts = countsOf({
      verdicts: [verdict("missing"), verdict("covered"), verdict("contradicts"), verdict("missing"), verdict("partial")],
    });
    expect(tallyOf(counts)).toEqual([
      { n: 1, label: "conflicts with your notes" },
      { n: 1, label: "partly there" },
      { n: 2, label: "not mentioned" },
      { n: 1, label: "idea covered" },
    ]);
  });

  it("use the plural verbs when there is more than one", () => {
    const counts = countsOf({ verdicts: [verdict("contradicts"), verdict("contradicts"), verdict("not_in_notes")] });
    expect(tallyOf(counts).map((part) => `${part.n} ${part.label}`)).toEqual([
      "2 conflict with your notes",
      "1 not in your notes",
    ]);
  });
});
