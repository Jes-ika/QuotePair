/**
 * Picks the technical words out of a set of notes, to bias speech recognition
 * towards them ("thylakoid" and "NADPH" are exactly what a recognizer gets
 * wrong). Pure, so it can be tested; the words are sent as `hotwords`.
 */

/** Capitalised words that are just sentence starters or ordinary vocabulary. */
const COMMON = new Set(
  (
    "a an the this that these those it its in on at by for and or but so if when where which who what why how " +
    "is are was were be been being to of with from into than then there their they we you your he she his her " +
    "not no all each both some most more less one two three four five also note example see use used using such " +
    "can may must will would should has have had do does did vs eg ie etc per as up down out over " +
    "definition overview introduction summary key main important types type steps step properties property " +
    "advantages disadvantages features benefits limitations examples applications"
  ).split(" "),
);

const MAX_HOTWORDS = 100;

const WORD = /[\p{L}\p{N}'-]+/gu;
const SENTENCE_END = /[.!?:]/;

const isAcronym = (word: string): boolean => /^[A-Z0-9][A-Z0-9-]*$/.test(word) && word.length <= 12;
const isLong = (word: string): boolean => word.length >= 9;
const stripPossessive = (word: string): string => word.replace(/'s$/i, "");
const isCapitalised = (word: string): boolean => /^[A-Z]/.test(word) && word !== word.toUpperCase();

interface Token {
  word: string;
  /** True when this word opens a line or follows a sentence-ending mark. */
  startsSentence: boolean;
}

function tokenize(line: string): Token[] {
  const tokens: Token[] = [];
  let startsSentence = true;
  for (const match of line.matchAll(WORD)) {
    const word = stripPossessive(match[0]).replace(/^['-]+|['-]+$/g, "");
    if (word.length >= 2) {
      tokens.push({ word, startsSentence });
    }
    const after = line[match.index! + match[0].length] ?? "";
    startsSentence = SENTENCE_END.test(after);
  }
  return tokens;
}

/**
 * Words worth biasing towards, in order of first appearance:
 *   - acronyms and formulas: ATP, TCP, CO2, H2O, C6H12O6
 *   - long words: photosynthesis, thylakoid, regularisation
 *   - names, judged by being capitalised somewhere other than at the start of
 *     a sentence: Calvin, Turing, Friday
 */
export function extractHotwords(notes: string, max = MAX_HOTWORDS): string[] {
  const lines = notes.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

  // First pass: which capitalised words occur mid-sentence, and so are names.
  const names = new Set<string>();
  for (const line of lines) {
    for (const token of tokenize(line)) {
      if (!token.startsSentence && isCapitalised(token.word)) names.add(token.word);
    }
  }

  const out: string[] = [];
  const seen = new Set<string>();
  const push = (word: string) => {
    const key = word.toLowerCase();
    if (out.length < max && !seen.has(key)) {
      seen.add(key);
      out.push(word);
    }
  };

  for (const line of lines) {
    for (const { word } of tokenize(line)) {
      if (COMMON.has(word.toLowerCase())) continue;
      if (isAcronym(word) || isLong(word) || names.has(word)) push(word);
    }
  }
  return out;
}
