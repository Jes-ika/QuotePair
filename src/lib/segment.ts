/**
 * Splits a transcript or a set of notes into numbered "units": the lines the
 * grader points at when it cites something. Deterministic and shared by the
 * server (analysis) and the labelling tools (eval), so a line number means the
 * same line everywhere.
 */

export interface Unit {
  /** 0-based position in the unit list. */
  index: number;
  text: string;
}

export interface SegmentOptions {
  /** Sentences longer than this are cut into pieces. Default 28. */
  maxWords?: number;
}

/** A tail shorter than this is folded into the previous piece. */
const MIN_TAIL_WORDS = 5;
/** How far back a cut may move to land after a comma or dash. */
const PUNCT_LOOKBACK_WORDS = 10;
/** Half of maxWords: a piece is never shortened below this. */
const PUNCT_MIN_FRACTION = 0.5;
/** A third of maxWords: a cut may move this far back to land on a sentence end. */
const SENTENCE_MIN_FRACTION = 1 / 3;

const CLOSERS = new Set(['"', "'", "\u201d", "\u2019", ")", "]", "*", "_"]);
const ABBREVIATIONS = new Set([
  "approx", "ca", "cf", "dept", "dr", "eq", "etc", "fig", "i.e", "ie", "jr", "mr", "mrs",
  "ms", "no", "prof", "resp", "sr", "st", "vs", "viz",
]);

/** The joined text of a unit list; quotes are verified against this. */
export const joinUnits = (units: Unit[]): string => units.map((u) => u.text).join("\n");

export function segmentText(source: string, opts: SegmentOptions = {}): Unit[] {
  const maxWords = opts.maxWords ?? 28;
  const pieces: string[] = [];

  for (const rawLine of source.replace(/\r\n?/g, "\n").split("\n")) {
    const line = cleanLine(rawLine);
    if (!line) continue;
    for (const sentence of splitSentences(line)) {
      pieces.push(...splitLong(sentence, maxWords));
    }
  }

  return pieces.map((text, index) => ({ index, text }));
}

/** Strips list markers, heading hashes and common markdown so a unit is plain prose. */
function cleanLine(raw: string): string {
  return raw
    .trim()
    .replace(/^>\s?/, "")
    .replace(/^#{1,6}\s+/, "")
    .replace(/^[-*\u2022\u00b7\u25aa\u25e6]\s+/, "")
    .replace(/^(?:\d{1,3}|[a-zA-Z])[.)]\s+/, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/(^|\s)\*([^*\s][^*]*?)\*(?=$|[\s.,;:)])/g, "$1$2")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** True when the word before `dotIdx` is an abbreviation or initial, so the "." ends no sentence. */
function isAbbreviation(line: string, dotIdx: number): boolean {
  let start = dotIdx;
  while (start > 0 && /[A-Za-z]/.test(line[start - 1]!)) start--;
  const run = line.slice(start, dotIdx);
  if (!run) return false;
  // "e.g.", "i.e.", "U.S.": what follows an inner dot is not a word of its own.
  if (/(^|\s)[A-Za-z]\.$/.test(line.slice(0, start))) return true;
  // "p. 4", "pp. 12", "sec. 3": a word followed by a number is a label, not a sentence end.
  if (/^\s+\d/.test(line.slice(dotIdx + 1))) return true;
  if (run.length > 1) return ABBREVIATIONS.has(run.toLowerCase());
  // A lone capital may be an initial ("A. Turing"); whether it really is one is
  // settled in splitLong, where a sentence boundary is the best place to cut.
  // A lone small letter is a variable the sentence ends on: "…grows with n."
  return /^[A-Z]$/.test(run);
}

function splitSentences(line: string): string[] {
  const out: string[] = [];
  const n = line.length;
  let start = 0;
  let i = 0;

  while (i < n) {
    const ch = line[i]!;
    if (ch !== "." && ch !== "!" && ch !== "?") {
      i++;
      continue;
    }
    let end = i + 1;
    while (end < n && line[end] === ch) end++; // "..." or "!!" is one terminator
    let after = end;
    while (after < n && CLOSERS.has(line[after]!)) after++;

    const atLineEnd = after >= n;
    if (atLineEnd || /\s/.test(line[after]!)) {
      const abbr = ch === "." && !atLineEnd && isAbbreviation(line, i);
      if (!abbr) {
        out.push(line.slice(start, after).trim());
        start = after;
      }
    }
    i = end;
  }

  const tail = line.slice(start).trim();
  if (tail) out.push(tail);
  return out.filter(Boolean);
}

/** How good a place word `p` is to end a piece: lower is better, 9 is nowhere special. */
function cutRank(words: string[], p: number): number {
  if (p <= 0 || p >= words.length) return 9;
  // A ". Capital" boundary the splitter left alone (a lone capital may be an initial).
  if (/[.!?]["')\]]*$/.test(words[p - 1]!) && /^[A-Z]/.test(words[p]!)) return 0;
  if (/[,;:\u2014\u2013-]["')\]]*$/.test(words[p - 1]!)) return 1;
  return 9;
}

/** Cuts a long sentence into pieces of roughly `maxWords` words, preferring sentence ends, then pauses. */
function splitLong(sentence: string, maxWords: number): string[] {
  const words = sentence.split(" ");
  if (words.length <= maxWords) return [sentence];

  const out: string[] = [];
  let start = 0;
  while (start < words.length) {
    let end = Math.min(start + maxWords, words.length);
    const earliest = start + Math.floor(maxWords * PUNCT_MIN_FRACTION);
    const latest = end;
    const shortest = start + Math.floor(maxWords * SENTENCE_MIN_FRACTION);
    let best = 9;
    for (let p = latest; p > start; p--) {
      const rank = cutRank(words, p);
      if (rank >= best) continue;
      const wordsIn = p - start;
      const tooShort = rank === 0 ? wordsIn < shortest : wordsIn < earliest || latest - p >= PUNCT_LOOKBACK_WORDS;
      if (tooShort) continue;
      best = rank;
      end = p; // scanning back from the limit, the latest boundary of a rank wins
      if (rank === 0) break;
    }
    if (words.length - end < MIN_TAIL_WORDS) end = words.length; // fold a short tail into this piece
    out.push(words.slice(start, end).join(" "));
    start = end;
  }
  return out;
}

/** Number of whitespace-separated words. */
export const countWords = (text: string): number => {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
};
