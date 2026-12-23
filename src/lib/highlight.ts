/**
 * Locates a verified quote inside the full line it came from, so the report
 * can show the quote highlighted in its own context. Ignores differences in
 * case and whitespace, which are exactly the differences the verifier tolerates.
 */

export interface Located {
  before: string;
  match: string;
  after: string;
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Splits `context` around the first occurrence of `quote`, or returns null. */
export function locateQuote(quote: string, context: string): Located | null {
  const pattern = quote
    .trim()
    .split(/\s+/)
    .map(escapeRegExp)
    .join("\\s+");
  if (!pattern) return null;
  const match = new RegExp(pattern, "i").exec(context);
  if (!match) return null;
  return {
    before: context.slice(0, match.index),
    match: match[0],
    after: context.slice(match.index + match[0].length),
  };
}
