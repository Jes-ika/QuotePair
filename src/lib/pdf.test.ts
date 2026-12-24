import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { extractPdfText, linesFromRuns, type PdfReader, type TextRun } from "./pdf";

const run = (text: string, x: number, y: number, width = text.length * 5, extra: Partial<TextRun> = {}): TextRun => ({
  text,
  x,
  y,
  width,
  height: 10,
  endOfLine: false,
  ...extra,
});

describe("linesFromRuns", () => {
  it("joins runs on one baseline from left to right, with a space where the gap is word-sized", () => {
    expect(linesFromRuns([run("Chlorophyll absorbs", 72, 684, 97), run("light energy", 176, 684)])).toEqual([
      "Chlorophyll absorbs light energy",
    ]);
  });

  it("writes runs that touch as one word, the way split and kerned text comes out", () => {
    // "synthesis" set separately 1 unit after "photo" (40 wide), and slightly off the baseline.
    expect(linesFromRuns([run("photo", 72, 100, 40), run("synthesis", 73, 98)])).toEqual(["photosynthesis"]);
  });

  it("reads lines top to bottom however the file orders them", () => {
    const runs = [run("third", 72, 100), run("first", 72, 140), run("second", 72, 120)];
    expect(linesFromRuns(runs)).toEqual(["first", "second", "third"]);
  });

  it("breaks a line where the PDF marks one, and at a column-wide gap", () => {
    expect(linesFromRuns([run("occurs in", 72, 100, 45, { endOfLine: true }), run("chloroplasts", 72, 100)])).toEqual([
      "occurs in",
      "chloroplasts",
    ]);
    // 10 wide text, then a gap of 80: a second column, not the next word.
    expect(linesFromRuns([run("light", 72, 100, 25), run("dark", 180, 100)])).toEqual(["light", "dark"]);
  });

  it("ignores blank runs and returns nothing for nothing", () => {
    expect(linesFromRuns([])).toEqual([]);
    expect(linesFromRuns([run("   ", 72, 100), run("", 72, 90), run("words", 72, 80)])).toEqual(["words"]);
  });
});

/** The same reader as the browser uses, in its Node build, so the test runs without a web worker. */
const nodeReader = async (): Promise<PdfReader> => {
  const legacy = await import("pdfjs-dist/legacy/build/pdf.mjs");
  legacy.GlobalWorkerOptions.workerSrc = import.meta.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs");
  return legacy;
};

const fixture = (): ArrayBuffer => {
  const bytes = readFileSync(new URL("./fixtures/notes.pdf", import.meta.url));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
};

describe("extractPdfText", () => {
  it("reads a two-page PDF into lines, with a blank line where the page breaks", async () => {
    const text = await extractPdfText(fixture(), nodeReader);
    expect(text.pages).toBe(2);
    expect(text.lines).toEqual([
      "Photosynthesis",
      "Occurs in the chloroplasts, mainly in the mesophyll cells of the leaf",
      "Chlorophyll absorbs light energy",
      "The Calvin cycle takes place in the stroma",
      "",
      "Light-dependent reactions take place in the thylakoid membranes",
    ]);
  });

  it("fails plainly on a file that is not a PDF, and releases the reader either way", async () => {
    const destroy = vi.fn(async () => {});
    const reader: PdfReader = {
      GlobalWorkerOptions: { workerSrc: "" },
      getDocument: () => ({ promise: Promise.reject(new Error("Invalid PDF structure")), destroy }),
    };
    await expect(extractPdfText(new TextEncoder().encode("not a pdf at all").buffer, async () => reader)).rejects.toThrow(
      /Invalid PDF structure/,
    );
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("releases the reader after a successful read", async () => {
    const destroy = vi.fn(async () => {});
    const page = { getTextContent: async () => ({ items: [{ str: "one line", transform: [0, 0, 0, 10, 72, 100], width: 40, height: 10, hasEOL: false }] }) };
    const reader: PdfReader = {
      GlobalWorkerOptions: { workerSrc: "" },
      getDocument: () => ({ promise: Promise.resolve({ numPages: 1, getPage: async () => page }), destroy }),
    };
    expect(await extractPdfText(new ArrayBuffer(0), async () => reader)).toEqual({ pages: 1, lines: ["one line"] });
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});
