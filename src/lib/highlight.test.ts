import { describe, expect, it } from "vitest";
import { locateQuote } from "./highlight";

const LINE = "I'm pretty sure all of this happens inside the mitochondria.";

describe("locateQuote", () => {
  it("splits the line around the quote", () => {
    expect(locateQuote("mitochondria", LINE)).toEqual({
      before: "I'm pretty sure all of this happens inside the ",
      match: "mitochondria",
      after: ".",
    });
  });

  it("handles a multi-word quote and a quote at the very start", () => {
    expect(locateQuote("all of this happens", LINE)).toMatchObject({ before: "I'm pretty sure ", after: " inside the mitochondria." });
    expect(locateQuote("I'm pretty sure", LINE)).toMatchObject({ before: "", match: "I'm pretty sure" });
  });

  it("ignores differences in case and whitespace", () => {
    expect(locateQuote("Mitochondria", LINE)?.after).toBe(".");
    expect(locateQuote("happens   inside", LINE)?.match).toBe("happens inside");
    expect(locateQuote("happens inside", "it happens   inside the cell")?.match).toBe("happens   inside");
  });

  it("treats regex special characters in the quote as plain text", () => {
    expect(locateQuote("O(1)", "Binary search is not O(1); it is O(log n).")?.before).toBe("Binary search is not ");
    expect(locateQuote("a+b", "cost is a+b on average")?.match).toBe("a+b");
  });

  it("returns null when the quote is not in the line or is empty", () => {
    expect(locateQuote("chloroplasts", LINE)).toBeNull();
    expect(locateQuote("", LINE)).toBeNull();
    expect(locateQuote("   ", LINE)).toBeNull();
    expect(locateQuote("mitochondria", "")).toBeNull();
  });
});
