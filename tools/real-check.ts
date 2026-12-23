/**
 * Runs the real grader on one explanation, through the app's own pipeline, and
 * prints what the report would show. For looking at grader quality on real
 * notes; not part of the app.
 *
 *   npm run real-check -- <topic> <transcript> [--runs 3] [--raw] [--json out.json]
 *
 *   <topic>       a sample topic id (see src/lib/seed-topics.ts) or --notes <file>
 *   <transcript>  a text file, or "sample" for the built-in sample explanation
 *
 * Settings are read from .env.local exactly as the server reads them. The key
 * is never printed.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { AnalysisError, analyzeExplanation } from "../src/lib/analyze.ts";
import { HttpChatModel } from "../src/lib/llm.ts";
import { SAMPLE_TRANSCRIPT, SEED_TOPICS } from "../src/lib/seed-topics.ts";
import type { AnalysisResult, ChatModel } from "../src/lib/types.ts";
import { sortForDisplay } from "../src/lib/verdict-copy.ts";
import type { VerifiedQuote, VerifiedVerdict } from "../src/lib/verdicts.ts";
import { loadSettings, parseOptions } from "./env.ts";

/** Wraps a model so every reply can be kept for the record. */
function recording(model: ChatModel, replies: string[]): ChatModel {
  return {
    name: model.name,
    async complete(messages, opts) {
      const turn = await model.complete(messages, opts);
      replies.push(turn.text);
      return turn;
    },
  };
}

const clip = (text: string, max = 120): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

/** `t8`, `n5`: the line a quote sits on, plus how it had to be matched if not exactly. */
function where(side: "t" | "n", quote: VerifiedQuote | null): string {
  if (!quote) return "  –  ";
  const line = quote.unit === null ? "?" : String(quote.unit + 1);
  const notes = [quote.scope === "unit" ? "whole line" : "", quote.tier === "exact" ? "" : quote.tier].filter(Boolean);
  return `${side}${line}${notes.length ? ` (${notes.join(", ")})` : ""}`;
}

function printVerdict(verdict: VerifiedVerdict): void {
  const sides: [string, "t" | "n", VerifiedQuote | null][] = [
    ["you said   ", "t", verdict.transcriptQuote],
    ["your notes ", "n", verdict.noteQuote],
  ];
  console.log(`  ${verdict.kind.toUpperCase().padEnd(12)} ${clip(verdict.concept, 60)}`);
  for (const [label, side, quote] of sides) {
    console.log(`      ${label} ${where(side, quote).padEnd(22)} ${quote ? `"${clip(quote.text, 96)}"` : ""}`);
  }
  console.log(`      why          ${clip(verdict.explanation, 200)}`);
}

function printRun(index: number, result: AnalysisResult): void {
  const { meta } = result;
  console.log(
    `── run ${index} · ${(meta.durationMs / 1000).toFixed(1)} s · ${meta.calls} call${meta.calls === 1 ? "" : "s"}` +
      ` · repair: ${meta.repair} · invalid items: ${meta.invalidItems}` +
      ` · ${result.verdicts.length} kept, ${result.dropped.length} dropped` +
      ` · tokens ${meta.promptTokens} in / ${meta.completionTokens} out`,
  );
  for (const verdict of sortForDisplay(result)) printVerdict(verdict);
  if (result.dropped.length) {
    console.log("  dropped (not shown to the student):");
    for (const dropped of result.dropped) {
      console.log(`      ${dropped.originalKind.padEnd(12)} ${clip(dropped.concept, 50).padEnd(50)} ${dropped.reason}`);
    }
  }
  console.log(`  summary: ${clip(result.summary, 300)}`);
}

/** How often each anchored point came back across the runs. */
function printConsistency(runs: AnalysisResult[]): void {
  if (runs.length < 2) return;
  const seen = new Map<string, { kind: string; concept: string; anchor: string; count: number }>();
  for (const result of runs) {
    for (const verdict of result.verdicts) {
      const t = verdict.transcriptQuote?.unit;
      const n = verdict.noteQuote?.unit;
      const anchor = `${t == null ? "–" : `t${t + 1}`}/${n == null ? "–" : `n${n + 1}`}`;
      const key = `${verdict.kind} ${anchor}`;
      const entry = seen.get(key) ?? { kind: verdict.kind, concept: verdict.concept, anchor, count: 0 };
      entry.count += 1;
      seen.set(key, entry);
    }
  }
  console.log(`── across ${runs.length} runs: point → times returned`);
  for (const entry of [...seen.values()].sort((a, b) => b.count - a.count || a.anchor.localeCompare(b.anchor))) {
    console.log(`  ${entry.anchor.padEnd(9)} ${entry.kind.padEnd(12)} ${clip(entry.concept, 50).padEnd(50)} ×${entry.count}`);
  }
}

async function main(): Promise<number> {
  const { options, positional } = parseOptions(process.argv.slice(2), ["raw"]);
  const [topicArg, transcriptArg] = positional;
  if (!topicArg || !transcriptArg) {
    console.error("usage: npm run real-check -- <topic> <transcript.txt|sample> [--runs N] [--raw] [--json out.json]");
    console.error(`sample topics: ${SEED_TOPICS.map((topic) => topic.id).join(", ")}`);
    return 2;
  }

  const settings = loadSettings();
  if (!settings.llm) {
    console.error("No grader configured: set QP_LLM_API_KEY in .env.local.");
    return 2;
  }

  const notesFile = typeof options.notes === "string" ? options.notes : null;
  const seed = SEED_TOPICS.find((topic) => topic.id === topicArg || topic.id === `seed-${topicArg}`);
  const topic = notesFile
    ? { title: typeof options.title === "string" ? options.title : path.basename(notesFile), notes: readFileSync(notesFile, "utf8") }
    : seed;
  if (!topic) {
    console.error(`Unknown topic "${topicArg}". Use a sample id or --notes <file>.`);
    return 2;
  }
  const transcript = transcriptArg === "sample" ? SAMPLE_TRANSCRIPT : readFileSync(transcriptArg, "utf8");
  const runs = Math.max(1, Number(options.runs) || 1);
  const showRaw = options.raw === true;
  const outFile = typeof options.json === "string" ? options.json : null;

  const model = new HttpChatModel(settings.llm);
  console.log(
    `grader ${model.name} · topic "${topic.title}" · transcript ${transcript.length} chars · notes ${topic.notes.length} chars · ${runs} run(s)`,
  );
  const results: AnalysisResult[] = [];
  const allReplies: string[][] = [];
  for (let run = 1; run <= runs; run += 1) {
    const replies: string[] = [];
    try {
      const result = await analyzeExplanation(
        { topicTitle: topic.title, transcript, notes: topic.notes },
        recording(model, replies),
      );
      results.push(result);
      allReplies.push(replies);
      printRun(run, result);
      if (showRaw) replies.forEach((reply, call) => console.log(`  [raw reply ${call + 1}]\n${reply}\n`));
    } catch (error) {
      const code = error instanceof AnalysisError ? error.code : undefined;
      console.error(`run ${run} failed: ${code ?? ""} ${error instanceof Error ? error.message : String(error)}`);
      for (const reply of replies) console.error(`  [raw reply]\n${reply}\n`);
      return 1;
    }
  }
  printConsistency(results);

  if (outFile) {
    const out = path.resolve(outFile);
    writeFileSync(out, JSON.stringify({ topic, transcript, runs: results, replies: allReplies }, null, 2));
    console.log(`written ${out}`);
  }
  return 0;
}

// Let open connections close on their own: exiting mid-close trips a libuv assertion on Windows.
main().then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  },
);
