"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { addSampleTopics, deleteTopic, listAnalysedSessions, listTopics } from "@/lib/db";
import { dueLabel, isDue, sortForHome } from "@/lib/scheduler";
import { countWords } from "@/lib/segment";
import type { Topic } from "@/lib/types";
import { useLoaded } from "@/lib/use-loaded";
import { Button, ButtonLink, Callout, LoadingLine } from "./ui";

interface HomeData {
  topics: Topic[];
  /** How many checks each topic has had. */
  checks: Map<string, number>;
  /** When this list was loaded: what "due" means for it. */
  now: number;
}

export function HomeView() {
  const load = useCallback(async (): Promise<HomeData> => {
    const [topics, sessions] = await Promise.all([listTopics(), listAnalysedSessions()]);
    const checks = new Map<string, number>();
    for (const session of sessions) checks.set(session.topicId, (checks.get(session.topicId) ?? 0) + 1);
    return { topics: topics.reverse(), checks, now: Date.now() };
  }, []);
  const home = useLoaded(load);
  const [busy, setBusy] = useState(false);

  if (home.status === "loading") return <LoadingLine>Loading your topics…</LoadingLine>;
  if (home.status === "error") {
    return (
      <Callout tone="bad" title="This browser's storage couldn't be read">
        <p>{home.message}</p>
      </Callout>
    );
  }
  const { topics, checks, now } = home.data;
  const dueCount = topics.filter((topic) => isDue(topic, now)).length;
  const sorted = sortForHome(topics, now);

  async function addSamples(): Promise<void> {
    setBusy(true);
    try {
      await addSampleTopics();
      home.reload();
    } finally {
      setBusy(false);
    }
  }

  async function remove(topic: Topic): Promise<void> {
    if (!window.confirm(`Delete "${topic.title}" and every check recorded against it?`)) return;
    await deleteTopic(topic.id);
    home.reload();
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl tracking-tight text-ink">Your topics</h1>
          <p className="mt-1 text-sm text-ink-soft">
            {topics.length === 0
              ? "Add the notes for something you need to know, then explain it from memory."
              : dueCount > 0
                ? `${dueCount === 1 ? "One topic is" : `${dueCount} topics are`} due for a check — explain them from memory again.`
                : "Pick a topic to explain it from memory and see where your notes disagree."}
          </p>
        </div>
        <ButtonLink href="/new">Add a topic</ButtonLink>
      </div>

      {topics.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line bg-card px-6 py-10 text-center">
          <h2 className="font-serif text-xl text-ink">Nothing here yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-soft">
            Topics live in this browser only. Paste the notes you actually study from: that is what your explanation
            is checked against.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <ButtonLink href="/new" variant="secondary">
              Add my notes
            </ButtonLink>
            <ButtonLink href="/demo">See a demo check</ButtonLink>
            <Button onClick={() => void addSamples()} disabled={busy} variant="secondary">
              {busy ? "Adding…" : "Try a sample topic"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {sorted.map((topic) => {
            const done = checks.get(topic.id) ?? 0;
            const due = dueLabel(topic, now);
            return (
            <div key={topic.id} className="group relative rounded-xl border border-line bg-card p-4 transition-colors hover:border-ink-faint">
              <Link href={`/t/${topic.id}`} className="block no-underline">
                <h2 className="pr-10 font-serif text-lg text-ink">{topic.title}</h2>
                <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-ink-soft">{snippet(topic)}</p>
              </Link>
              <p className="tnum mt-3 text-xs text-ink-faint">
                {countWords(topic.notes)} words of notes · {done} {done === 1 ? "check" : "checks"}
                {due ? (
                  <>
                    {" · "}
                    <span className={isDue(topic, now) ? "text-warn" : undefined}>{due}</span>
                  </>
                ) : null}
              </p>
              <button
                type="button"
                onClick={() => void remove(topic)}
                aria-label={`Delete ${topic.title}`}
                className="absolute top-3 right-3 cursor-pointer rounded px-2 py-1 text-xs text-ink-faint opacity-0 transition-opacity hover:text-bad group-focus-within:opacity-100 group-hover:opacity-100"
              >
                Delete
              </button>
            </div>
            );
          })}
          <button
            type="button"
            onClick={() => void addSamples()}
            disabled={busy}
            className="cursor-pointer rounded-xl border border-dashed border-line px-4 py-4 text-left text-sm text-ink-soft transition-colors hover:border-ink-faint hover:text-ink disabled:opacity-60"
          >
            {busy ? "Adding…" : topics.some((topic) => topic.seed) ? "Restore sample topics" : "+ Add the six sample topics"}
          </button>
        </div>
      )}

      <section className="mt-12 border-t border-line pt-8">
        <h2 className="font-serif text-xl text-ink">How it works</h2>
        <ol className="mt-4 grid gap-5 sm:grid-cols-3">
          {STEPS.map((step, index) => (
            <li key={step.title} className="text-sm leading-relaxed text-ink-soft">
              <p className="tnum text-xs font-semibold text-ink-faint">Step {index + 1}</p>
              <h3 className="mt-1 font-semibold text-ink">{step.title}</h3>
              <p className="mt-1">{step.body}</p>
            </li>
          ))}
        </ol>
        <Callout tone="neutral" className="mt-6">
          <p>
            Every quote on a report is copied from your own explanation or your own notes; the grader only points at
            lines. A point that cannot be tied to a real line is thrown away, and the report says how many were.
          </p>
        </Callout>
        <p className="mt-4 text-sm">
          <Link
            href="/demo"
            className="underline decoration-line underline-offset-2 transition-colors hover:text-ink"
          >
            See one whole check with canned data
          </Link>{" "}
          — no key, nothing leaves the browser.
        </p>
      </section>
    </div>
  );
}

const STEPS = [
  {
    title: "Explain out loud, from memory",
    body: "Talk for a minute or two. QuotePair writes down what you said, and you can correct anything it misheard before anything is checked.",
  },
  {
    title: "The grader points at lines",
    body: "Your explanation and your notes are each split into numbered lines. A model compares the two and points at the lines behind each point it raises.",
  },
  {
    title: "You see each point as a pair",
    body: "What you said, beside the line of your notes that backs it up or contradicts it, with a line number you can jump to.",
  },
];

/** The start of the notes, minus a first line that just repeats the title and any list markers. */
const snippet = (topic: Topic): string => {
  const lines = topic.notes.trim().split(/\r?\n/);
  if (lines.length > 1 && lines[0]!.trim().toLowerCase() === topic.title.trim().toLowerCase()) lines.shift();
  const flat = lines.map((line) => line.replace(/^\s*(?:[-*•·]|\d+[.)])\s+/, "")).join(" ").replace(/\s+/g, " ").trim();
  return flat.length > 140 ? `${flat.slice(0, 140).trimEnd()}…` : flat;
};
