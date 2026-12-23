/**
 * Scores the grader against a labelled set, exactly as docs/labeling-protocol.md
 * defines it, and writes the numbers together with everything needed to audit
 * them. Nothing in here changes what the grader does.
 *
 *   npm run eval -- set-a [--runs 3] [--only a01,a04]
 *   npm run eval -- set-b            # refuses unless the frozen files match the source
 *
 * eval/<set>/<id>/ holds transcript.txt, notes.txt and label.json.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { analyzeExplanation, AnalysisError } from "../src/lib/analyze.ts";
import { HttpChatModel, ModelError } from "../src/lib/llm.ts";
import { MockChatModel } from "../src/lib/mock-model.ts";
import { addScores, emptyScore, report, scoreRun, type Label, type Scored } from "../src/lib/score.ts";
import type { AnalysisResult, ChatModel } from "../src/lib/types.ts";
import { loadSettings, parseOptions, projectRoot } from "./env.ts";

/** The files a change to which changes predictions. Kept verbatim in eval/frozen-prompts/. */
export const FROZEN_FILES = ["segment.ts", "prompts.ts", "anchors.ts", "verdicts.ts", "analyze.ts", "limits.ts"];

interface Example {
  id: string;
  dir: string;
  transcript: string;
  notes: string;
  label: Label;
}

const git = (...args: string[]): string => {
  try {
    // stderr stays quiet: a missing tag is an expected answer, handled by the caller.
    return execFileSync("git", args, { cwd: projectRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
};

function loadLabel(raw: unknown, id: string): Label {
  const label = raw as Partial<Label> & { title?: string };
  const problems: string[] = [];
  if (!label || typeof label !== "object") problems.push("label.json is not an object");
  else {
    if (typeof label.labeledAt !== "string" || Number.isNaN(Date.parse(label.labeledAt))) problems.push("labeledAt is missing or not a date");
    if (typeof label.labeler !== "string" || !label.labeler.trim()) problems.push("labeler is missing");
    if (!Array.isArray(label.notes) || label.notes.length === 0) problems.push("notes is empty: label the notes line by line");
    if (!Array.isArray(label.claims)) problems.push("claims is missing (use [] when the explanation makes no claim outside the notes)");
    if (label.draftedBy !== undefined && label.draftedBy !== "human" && label.draftedBy !== "ai") problems.push("draftedBy must be \"human\" or \"ai\"");
  }
  if (problems.length) throw new Error(`${id}: ${problems.join("; ")}`);
  return { ...label, draftedBy: label.draftedBy ?? "human", verifiedBy: label.verifiedBy ?? null } as Label;
}

/** The reported number comes from the held-out set, so its labels must be ones a person has checked. */
function assertVerified(example: Example): void {
  if (!example.label.verifiedBy?.trim()) {
    throw new Error(`${example.id}: verifiedBy is empty. A label counts for the held-out set only after a person has checked every line.`);
  }
}

function loadExamples(dir: string, only: Set<string> | null): Example[] {
  if (!existsSync(dir)) throw new Error(`No such set directory: ${dir}`);
  const examples: Example[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || (only && !only.has(entry.name))) continue;
    const exampleDir = path.join(dir, entry.name);
    const files = ["transcript.txt", "notes.txt", "label.json"].filter((name) => !existsSync(path.join(exampleDir, name)));
    if (files.length) throw new Error(`${entry.name}: missing ${files.join(", ")}`);
    examples.push({
      id: entry.name,
      dir: exampleDir,
      transcript: readFileSync(path.join(exampleDir, "transcript.txt"), "utf8"),
      notes: readFileSync(path.join(exampleDir, "notes.txt"), "utf8"),
      label: loadLabel(JSON.parse(readFileSync(path.join(exampleDir, "label.json"), "utf8")), entry.name),
    });
  }
  if (examples.length === 0) throw new Error(`No labelled examples in ${dir}`);
  return examples;
}

/** For the held-out set: the source must be byte-for-byte what was frozen. */
function checkFrozen(): { matches: boolean; differences: string[] } {
  const differences: string[] = [];
  for (const name of FROZEN_FILES) {
    const frozen = path.join(projectRoot, "eval", "frozen-prompts", name);
    const source = path.join(projectRoot, "src", "lib", name);
    if (!existsSync(frozen)) differences.push(`${name} is not in eval/frozen-prompts/`);
    else if (readFileSync(frozen, "utf8") !== readFileSync(source, "utf8")) differences.push(`${name} differs from eval/frozen-prompts/${name}`);
  }
  return { matches: differences.length === 0, differences };
}

const pct = (part: number, whole: number): string => (whole === 0 ? "  – " : `${Math.round((100 * part) / whole)}%`.padStart(3));

async function main(): Promise<number> {
  const { options, positional } = parseOptions(process.argv.slice(2), []);
  const set = positional[0];
  if (!set) {
    console.error("usage: npm run eval -- <set> [--runs N] [--only id,id] [--dir eval]");
    return 2;
  }
  const runs = Math.max(1, Number(options.runs) || 3);
  const only = typeof options.only === "string" ? new Set(options.only.split(",").map((id) => id.trim()).filter(Boolean)) : null;
  // resolve, not join: --dir may be an absolute path outside the project.
  const dir = path.resolve(projectRoot, typeof options.dir === "string" ? options.dir : "eval", set);
  const heldOut = /b$/.test(set) || options["require-frozen"] === true;

  const settings = loadSettings();
  const model: ChatModel | null = settings.mockModel ? new MockChatModel() : settings.llm ? new HttpChatModel(settings.llm) : null;
  if (!model) {
    console.error("No grader configured: set QP_LLM_API_KEY in .env.local.");
    return 2;
  }

  const examples = loadExamples(dir, only);
  if (heldOut) for (const example of examples) assertVerified(example);
  const frozen = checkFrozen();
  const head = git("rev-parse", "HEAD");
  const frozenCommit = git("rev-parse", "prompt-freeze^{commit}");
  const startedAt = new Date();

  console.log(`set ${set} · ${examples.length} explanations · ${runs} runs each · grader ${model.name}`);
  console.log(`commit ${head || "(not a git checkout)"}`);
  if (heldOut) {
    if (!frozenCommit) {
      console.error("Refusing: the held-out set is scored only at the tag `prompt-freeze`, which does not exist yet.");
      return 2;
    }
    if (!frozen.matches) {
      console.error("Refusing: the grader's files differ from the frozen copies.");
      for (const difference of frozen.differences) console.error(`  ${difference}`);
      return 2;
    }
    if (!head || head !== frozenCommit) {
      // Later commits may change the interface freely; the grading files themselves are what is frozen.
      console.log(`frozen at ${frozenCommit}; the grading files are identical to it`);
    }
  }

  let total: Scored = emptyScore();
  const failedRuns: { id: string; run: number; error: string }[] = [];
  const detail: Record<string, unknown>[] = [];
  const perExample: { id: string; labelledAt: string; hits: number; flagged: number; trueGaps: number; kindMatches: number }[] = [];

  for (const example of examples) {
    if (Date.parse(example.label.labeledAt) > startedAt.getTime()) {
      console.error(`Refusing ${example.id}: its label is dated after this run started. Labels come first.`);
      return 2;
    }
    let exampleScore: Scored = emptyScore();
    const runsDetail: Record<string, unknown>[] = [];
    for (let run = 1; run <= runs; run += 1) {
      let result: AnalysisResult;
      try {
        result = await analyzeExplanation(
          { topicTitle: example.label.title, transcript: example.transcript, notes: example.notes },
          model,
        );
      } catch (error) {
        const why =
          error instanceof AnalysisError ? `${error.code}: ${error.message}` : error instanceof ModelError ? `${error.kind}: ${error.message}` : String(error);
        failedRuns.push({ id: example.id, run, error: why });
        console.error(`  ${example.id} run ${run} failed: ${why}`);
        continue;
      }
      const score = scoreRun(example.label, result);
      exampleScore = addScores(exampleScore, score);
      runsDetail.push({
        run,
        verdicts: result.verdicts.map((v) => ({
          kind: v.kind,
          concept: v.concept,
          t: v.transcriptQuote?.unit != null ? v.transcriptQuote.unit + 1 : null,
          n: v.noteQuote?.unit != null ? v.noteQuote.unit + 1 : null,
        })),
        dropped: result.dropped,
        meta: result.meta,
        misses: score.misses,
        falseAlarms: score.falseAlarms,
      });
    }
    total = addScores(total, exampleScore);
    const completed = exampleScore.runs;
    perExample.push({
      id: example.id,
      labelledAt: example.label.labeledAt,
      hits: exampleScore.hits,
      flagged: exampleScore.flagged,
      trueGaps: exampleScore.trueGaps,
      kindMatches: exampleScore.kindMatches,
    });
    console.log(
      `  ${example.id.padEnd(6)} ${completed}/${runs} runs · precision ${pct(exampleScore.hits, exampleScore.flagged)} (${exampleScore.hits}/${exampleScore.flagged})` +
        ` · recall ${pct(exampleScore.hits, exampleScore.trueGaps)} (${exampleScore.hits}/${exampleScore.trueGaps})` +
        ` · kind ${pct(exampleScore.kindMatches, exampleScore.hits)} · misses ${exampleScore.misses.length}, false alarms ${exampleScore.falseAlarms.length}`,
    );
    detail.push({ id: example.id, label: example.label, runs: runsDetail });
    console.log(`         labelled by ${example.label.labeler}, checked by ${example.label.verifiedBy ?? "nobody yet"}${example.label.draftedBy === "ai" ? " (AI-drafted)" : ""}`);
  }

  console.log();
  for (const line of report(total)) console.log(line === "" ? line : `   ${line}`);
  if (failedRuns.length) console.log(`   ${failedRuns.length} run(s) failed and are not counted in any number`);

  const listMisses = new Map<string, number>();
  for (const miss of total.misses) {
    const key = `${miss.id} n${miss.n} (${miss.status})`;
    listMisses.set(key, (listMisses.get(key) ?? 0) + 1);
  }
  if (listMisses.size) {
    console.log("\n   misses (true gaps with no flag), by example and line:");
    for (const [key, count] of listMisses) console.log(`     ${key} ×${count}`);
  }
  const listAlarms = new Map<string, number>();
  for (const alarm of total.falseAlarms) {
    const key = `${alarm.id} n${alarm.n} (${alarm.kinds.join(", ")})`;
    listAlarms.set(key, (listAlarms.get(key) ?? 0) + 1);
  }
  if (listAlarms.size) {
    console.log("\n   false alarms (flags on lines labelled covered), by example and line:");
    for (const [key, count] of listAlarms) console.log(`     ${key} ×${count}`);
  }

  const outDir = path.join(projectRoot, "eval", "results");
  mkdirSync(outDir, { recursive: true });
  const stamp = startedAt.toISOString().replace(/[:.]/g, "-");
  const out = path.join(outDir, `${set}-${stamp}.json`);
  writeFileSync(
    out,
    JSON.stringify(
      {
        set,
        runs,
        startedAt: startedAt.toISOString(),
        finishedAt: new Date().toISOString(),
        commit: head,
        frozenCommit: frozenCommit || null,
        gradingFilesMatchFrozen: frozen.matches,
        grader: { model: model.name, mock: model.name === "mock", reasoningEffort: settings.llm?.reasoningEffort ?? null, temperature: 0.2 },
        total,
        failedRuns,
        examples: detail,
      },
      null,
      2,
    ),
  );
  console.log(`\nwritten ${path.relative(projectRoot, out)}`);
  return 0;
}


main().then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  },
);
