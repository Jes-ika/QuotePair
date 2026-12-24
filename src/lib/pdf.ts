/**
 * Reading the text out of a PDF of notes, in the browser. The file is read in
 * the tab and goes no further: nothing is uploaded.
 */

/** One run of text as a PDF holds it: characters at a position on the page. */
export interface TextRun {
  text: string;
  /** Left edge and baseline, in PDF units (1/72 inch; larger y is higher). */
  x: number;
  y: number;
  width: number;
  /** Text height, used to judge gaps between runs. */
  height: number;
  /** True when the PDF puts a line break after this run. */
  endOfLine: boolean;
}

/** Runs whose baselines differ by less than this are one line; PDF kerning jitters them. */
const SAME_LINE = 3;
/** A gap wider than this many text heights is a space between words. */
const SPACE = 0.2;
/** A gap wider than this many text heights is a column break, not a word gap. */
const COLUMN = 6;

/**
 * Assembles runs into lines the way they read: runs on one baseline form a
 * line, left to right, and lines run top to bottom.
 */
export function linesFromRuns(runs: TextRun[]): string[] {
  const visible = runs.filter((run) => run.text.trim() !== "").sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: string[] = [];
  let line = "";
  let open = false;
  let lineEndsAt = 0;
  let baseline = 0;
  let height = 0;

  for (const run of visible) {
    const gap = run.x - lineEndsAt;
    const onSameLine = open && Math.abs(run.y - baseline) <= SAME_LINE && gap <= COLUMN * height;
    if (onSameLine) {
      line += (gap > SPACE * height ? " " : "") + run.text;
    } else {
      if (open) lines.push(line.trim());
      line = run.text;
      open = true;
      baseline = run.y;
      height = run.height;
    }
    lineEndsAt = run.x + run.width;
    if (run.endOfLine) {
      lines.push(line.trim());
      open = false;
    }
  }
  if (open) lines.push(line.trim());
  return lines;
}

/** The parts of pdf.js used here, so the browser build and the Node build are interchangeable. */
export interface PdfReader {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(source: { data: Uint8Array; verbosity: 0 }): { promise: Promise<PdfDocument>; destroy(): Promise<void> };
}

export interface PdfDocument {
  numPages: number;
  getPage(number: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }> }>;
}

export interface PdfText {
  pages: number;
  /** One string per line of text; a blank line marks each page break. */
  lines: string[];
}

const browserReader = async (): Promise<PdfReader> => {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.mjs", import.meta.url).toString();
  return pdfjs;
};

/** One text run as pdf.js reports it, narrowed to what `linesFromRuns` needs. */
function toRun(item: unknown): TextRun | null {
  if (typeof item !== "object" || item === null || !("str" in item)) return null;
  const text = item as { str: unknown; transform: unknown[]; width: unknown; height: unknown; hasEOL: unknown };
  if (typeof text.str !== "string") return null;
  const scaleY = Math.hypot(Number(text.transform[2]) || 0, Number(text.transform[3]) || 0);
  return {
    text: text.str,
    x: Number(text.transform[4]) || 0,
    y: Number(text.transform[5]) || 0,
    width: Number(text.width) || 0,
    height: Math.abs(Number(text.height)) || scaleY || 10,
    endOfLine: text.hasEOL === true,
  };
}

/**
 * Reads the text of every page. pdf.js is loaded only when a PDF is actually
 * opened, so it costs nothing until then.
 */
export async function extractPdfText(data: ArrayBuffer, loadReader: () => Promise<PdfReader> = browserReader): Promise<PdfText> {
  const reader = await loadReader();
  // Warnings off: an odd PDF would otherwise fill the student's console with pdf.js internals.
  const task = reader.getDocument({ data: new Uint8Array(data), verbosity: 0 });
  let document: PdfDocument;
  try {
    document = await task.promise;
    const lines: string[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      if (pageNumber > 1) lines.push("");
      lines.push(...linesFromRuns(content.items.map(toRun).filter((run): run is TextRun => run !== null)));
    }
    return { pages: document.numPages, lines };
  } finally {
    // Releases the worker and the parsed pages, whether reading succeeded or failed.
    await task.destroy();
  }
}
