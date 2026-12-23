/**
 * Turns exported checks into examples to label. It copies what was said and
 * the notes, and writes an EMPTY label: labelling is a person's job, done from
 * the numbered lines, before the grader is ever run on that explanation.
 *
 *   npm run eval-import -- set-a ~/Downloads/quotepair-*.json
 *
 * An export that already carries a report has been graded, so it can only go
 * into the development set. For any other set the tool refuses it.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ExportFile } from "../src/lib/export.ts";
import { parseOptions, projectRoot } from "./env.ts";

const { positional } = parseOptions(process.argv.slice(2));
const [set, ...files] = positional;
if (!set || files.length === 0) {
  console.error("usage: npm run eval-import -- <set> <export.json> [more exports...]");
  process.exit(2);
}

const DEVELOPMENT_SET = "set-a";
/** "a01" in set-a, "b03" in set-b: the prefix is the set's own letter. */
const prefix = set.replace(/^set-/, "").replace(/[^a-z]/g, "");
const setDir = path.join(projectRoot, "eval", set);

function nextIndex(): number {
  if (!existsSync(setDir)) return 1;
  const used = readdirSync(setDir)
    .map((name) => new RegExp(`^${prefix}(\\d+)$`).exec(name))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => Number(match[1]));
  return (used.length ? Math.max(...used) : 0) + 1;
}

mkdirSync(setDir, { recursive: true });
let next = nextIndex();

for (const file of files) {
  const exported = JSON.parse(readFileSync(file, "utf8")) as ExportFile;
  const graded = exported.session.analysis !== null;
  if (graded && set !== DEVELOPMENT_SET) {
    console.error(`${path.basename(file)}: already graded, so it belongs to ${DEVELOPMENT_SET}, not ${set}.`);
    process.exitCode = 1;
    continue;
  }
  const id = `${prefix}${String(next).padStart(2, "0")}`;
  const dir = path.join(setDir, id);
  mkdirSync(dir);
  writeFileSync(path.join(dir, "transcript.txt"), `${exported.session.transcript.trim()}\n`);
  writeFileSync(path.join(dir, "notes.txt"), `${exported.topic.notes.trim()}\n`);
  writeFileSync(
    path.join(dir, "label.json"),
    `${JSON.stringify(
      {
        id,
        title: exported.topic.title,
        labeledAt: "",
        labeler: "",
        secondReader: null,
        // Filled in by hand. `npm run segment -- eval/<set>/<id>/transcript.txt eval/<set>/<id>/notes.txt` prints the lines.
        notes: [],
        claims: [],
        source: { inputMode: exported.session.inputMode, exportedAt: exported.exportedAt, alreadyGraded: graded },
      },
      null,
      2,
    )}\n`,
  );
  const words = (exported.session.transcript.trim().match(/\S+/g) ?? []).length;
  const noteLines = exported.topic.notes.split(/\r?\n/).filter((line) => line.trim()).length;
  console.log(
    `${id}  ${words} words explained, ${noteLines} note lines${graded ? "  (already graded: development set only)" : ""}  label to fill in: eval/${set}/${id}/label.json`,
  );
  next += 1;
}
