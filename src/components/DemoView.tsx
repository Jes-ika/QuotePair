"use client";

import Link from "next/link";
import { useState } from "react";
import { ReportView } from "@/components/ReportView";
import { Button, ButtonLink, Callout, PageTitle } from "@/components/ui";
import { analyzeExplanation, AnalysisError } from "@/lib/analyze";
import { LIMITS } from "@/lib/limits";
import { MockChatModel } from "@/lib/mock-model";
import { SAMPLE_TRANSCRIPT, SEED_TOPICS } from "@/lib/seed-topics";
import type { AnalysisResult } from "@/lib/types";
import { countWords } from "@/lib/segment";
import { errorMessage } from "@/lib/use-loaded";

const DEMO_TOPIC = SEED_TOPICS.find((topic) => topic.id === "seed-photosynthesis")!;

/**
 * One check the visitor can run with no key and no server: the whole pipeline
 * (numbered lines, verdicts tied to real lines, quotes copied from the text)
 * runs in the browser against a stand-in grader that only knows this sample.
 * The stand-in grades by keyword, so editing the explanation changes the
 * verdicts — honestly, if crudely.
 */
export function DemoView() {
  const [text, setText] = useState(SAMPLE_TRANSCRIPT);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(): Promise<void> {
    setRunning(true);
    setError(null);
    try {
      const analysis = await analyzeExplanation(
        { topicTitle: DEMO_TOPIC.title, transcript: text, notes: DEMO_TOPIC.notes },
        new MockChatModel(),
      );
      setResult(analysis);
    } catch (caught) {
      setResult(null);
      setError(caught instanceof AnalysisError ? caught.message : errorMessage(caught));
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle eyebrow="Demo · nothing is sent anywhere" title="See one check, start to finish">
        <p className="text-sm text-ink-soft">
          This page runs the real pipeline — numbered lines, verdicts tied to real lines, quotes copied from the text —
          but with a stand-in grader that only knows this one sample. The real product calls a language model and
          verifies its citations the same way.
        </p>
      </PageTitle>

      <Callout tone="neutral" className="mb-6">
        <p>
          The sample explanation below plants one error and skips a couple of the notes. Edit it and run the check
          again: the stand-in grades by keyword, so the verdicts change. In the app, your own notes and your own
          explanation take their place.
        </p>
      </Callout>

      <label htmlFor="qp-demo-explanation" className="text-sm font-semibold text-ink">
        The explanation, as if spoken from memory
      </label>
      <textarea
        id="qp-demo-explanation"
        rows={8}
        maxLength={LIMITS.transcriptMax}
        value={text}
        onChange={(event) => setText(event.target.value)}
        className="mt-2 w-full resize-y rounded-lg border border-line bg-card px-3.5 py-3 font-serif text-base text-ink focus:border-note"
      />
      <div className="mt-2 flex items-center justify-between text-xs text-ink-faint">
        <span className="tnum">{countWords(text)} words</span>
        <button
          type="button"
          onClick={() => {
            setText(SAMPLE_TRANSCRIPT);
            setResult(null);
            setError(null);
          }}
          className="cursor-pointer underline underline-offset-2 hover:text-ink"
        >
          Reset the sample
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button size="lg" disabled={running || text.trim().length < LIMITS.transcriptMin} onClick={() => void run()}>
          {running ? "Checking…" : "Run the check"}
        </Button>
        <ButtonLink href="/new" variant="secondary" size="lg">
          Check my own notes
        </ButtonLink>
      </div>

      {error ? (
        <Callout tone="bad" title="The check didn't go through" className="mt-6">
          <p>{error}</p>
        </Callout>
      ) : null}

      {result ? (
        <div className="mt-8">
          <p className="mb-4 text-xs text-ink-faint">
            Not saved: the demo keeps nothing. <Link href="/new" className="underline decoration-line underline-offset-2 hover:text-ink">Add your own notes</Link>{" "}
            to start for real.
          </p>
          <ReportView result={result} disagreements={[]} />
        </div>
      ) : null}
    </div>
  );
}
