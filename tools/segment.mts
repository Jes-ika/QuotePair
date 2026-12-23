/**
 * Prints a transcript and a set of notes as the numbered lines the grader
 * sees. Labelers write labels on these same lines (docs/labeling-protocol.md),
 * which is what lets a prediction be matched to a label by exact line number.
 *
 *   node tools/segment.ts <transcript.txt> <notes.txt>
 *
 * Uses the app's own segmenter, so the line numbers match the app exactly.
 */
import { readFileSync } from "node:fs";
import { segmentText } from "../src/lib/segment.ts";

const [transcriptPath, notesPath] = process.argv.slice(2);
if (!transcriptPath || !notesPath) {
  console.error("usage: node tools/segment.ts <transcript.txt> <notes.txt>");
  process.exit(2);
}

function show(label: string, tag: "t" | "n", text: string): void {
  const units = segmentText(text);
  console.log(`\n== ${label} (${units.length} lines) ==`);
  for (const unit of units) console.log(`[${tag}${unit.index + 1}] ${unit.text}`);
}

show("TRANSCRIPT", "t", readFileSync(transcriptPath, "utf8"));
show("NOTES", "n", readFileSync(notesPath, "utf8"));
