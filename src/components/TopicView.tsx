"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { deleteTopic, getTopic, listSessions, saveTopic } from "@/lib/db";
import { lineProgress } from "@/lib/progress";
import { LIMITS } from "@/lib/limits";
import { dueLabel } from "@/lib/scheduler";
import { countWords, segmentText } from "@/lib/segment";
import type { Session, Topic } from "@/lib/types";
import { errorMessage, formatDate, useLoaded } from "@/lib/use-loaded";
import { countsOf } from "@/lib/verdict-copy";
import { ProgressView } from "./ProgressView";
import { Button, ButtonLink, Callout, LoadingLine, PageTitle } from "./ui";

interface TopicData {
  topic?: Topic;
  sessions: Session[];
  /** When the topic was loaded: what "due" means here. */
  now: number;
}

export function TopicView({ topicId }: { topicId: string }) {
  const load = useCallback(async (): Promise<TopicData> => {
    const [topic, sessions] = await Promise.all([getTopic(topicId), listSessions(topicId)]);
    return { topic, sessions: sessions.reverse(), now: Date.now() };
  }, [topicId]);
  const state = useLoaded(load);
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function saveNotes(topic: Topic): Promise<void> {
    setError(null);
    try {
      await saveTopic({ ...topic, notes: draft.trim(), updatedAt: Date.now() });
      setEditing(false);
      state.reload();
    } catch (error) {
      setError(errorMessage(error));
    }
  }

  async function removeTopic(): Promise<void> {
    if (!window.confirm("Delete this topic and every check recorded against it?")) return;
    await deleteTopic(topicId);
    router.push("/");
  }

  if (state.status === "loading") return <LoadingLine>Loading the topic…</LoadingLine>;
  if (state.status === "error") {
    return (
      <Callout tone="bad" title="The topic couldn't be loaded">
        <p>{state.message}</p>
      </Callout>
    );
  }
  const { topic, sessions } = state.data;
  if (!topic) {
    return (
      <div>
        <Callout tone="warn" title="That topic isn't in this browser">
          <p>Topics live in the browser they were created in.</p>
        </Callout>
        <div className="mt-5 flex gap-3">
          <ButtonLink href="/new">Add a topic</ButtonLink>
          <ButtonLink href="/" variant="secondary">
            Home
          </ButtonLink>
        </div>
      </div>
    );
  }

  const checked = sessions.filter((session) => session.analysis);
  const due = dueLabel(topic, state.data.now);
  const progress = lineProgress(checked, topic.notes);
  // The same count the server makes before a check, so edited notes can never outgrow one.
  const draftLines = segmentText(draft).length;
  const draftTooLong = draftLines > LIMITS.notesMaxLines;

  return (
    <div>
      <PageTitle
        eyebrow={
          <>
            Topic · {countWords(topic.notes)} words of notes{due ? ` · next check ${due}` : ""}
          </>
        }
        title={topic.title}
      >
        <p className="text-sm text-ink-soft">Explain it from memory, then compare what you said with these notes.</p>
      </PageTitle>

      {error ? (
        <Callout tone="bad" className="mb-4">
          <p>{error}</p>
        </Callout>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <ButtonLink href={`/t/${topic.id}/explain`} size="lg">
          Explain it from memory
        </ButtonLink>
        <Button
          variant="secondary"
          size="lg"
          onClick={() => {
            setDraft(topic.notes);
            setEditing((value) => !value);
          }}
        >
          {editing ? "Stop editing" : "Edit notes"}
        </Button>
        <Button variant="danger" size="lg" onClick={() => void removeTopic()}>
          Delete
        </Button>
      </div>

      <section className="mt-8">
        <h2 className="text-sm font-semibold tracking-widest text-ink-faint uppercase">Notes this topic is checked against</h2>
        {editing ? (
          <div className="mt-3">
            <textarea
              value={draft}
              maxLength={LIMITS.notesMax}
              onChange={(event) => setDraft(event.target.value)}
              rows={16}
              className="w-full resize-y rounded-lg border border-line bg-card px-3.5 py-3 font-serif text-base text-ink focus:border-note"
            />
            {draftTooLong ? (
              <p className="mt-2 text-sm text-warn">
                {draftLines} numbered lines: one check covers {LIMITS.notesMaxLines}. Save these notes as two topics.
              </p>
            ) : null}
            <div className="mt-3 flex gap-3">
              <Button onClick={() => void saveNotes(topic)} disabled={draft.trim().length < LIMITS.notesMin || draftTooLong}>
                Save notes
              </Button>
              <Button variant="secondary" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-3 rounded-xl border border-note-line bg-note-soft px-5 py-4">
            <p className="whitespace-pre-wrap font-serif text-base leading-relaxed text-ink">{topic.notes}</p>
          </div>
        )}
      </section>

      {progress ? <ProgressView progress={progress} /> : null}

      <section className="mt-10">
        <h2 className="font-serif text-xl text-ink">
          Past checks <span className="tnum text-base font-normal text-ink-faint">· {checked.length}</span>
        </h2>
        {checked.length === 0 ? (
          <p className="mt-2 text-sm text-ink-soft">No explanations checked yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-card">
            {checked.map((session) => {
              const counts = countsOf(session.analysis!);
              return (
                <li key={session.id}>
                  <Link
                    href={`/t/${topic.id}/s/${session.id}`}
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 no-underline transition-colors hover:bg-paper"
                  >
                    <span className="text-sm font-medium text-ink">{formatDate(session.createdAt)}</span>
                    <span className="tnum text-sm text-ink-soft">
                      {counts.covered} covered · {counts.flagged} to review
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
