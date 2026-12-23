"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { ReportView } from "@/components/ReportView";
import { Button, ButtonLink, Callout, LoadingLine, PageTitle } from "@/components/ui";
import { deleteSession, getSession, getTopic, setSessionDisagreements } from "@/lib/db";
import { buildExport, copyText, downloadJson, exportFileName } from "@/lib/export";
import { countWords } from "@/lib/segment";
import type { Session, Topic } from "@/lib/types";
import { errorMessage, formatDate, useLoaded } from "@/lib/use-loaded";

interface SessionData {
  topic?: Topic;
  session?: Session;
}

export function SessionView({ topicId, sessionId }: { topicId: string; sessionId: string }) {
  const load = useCallback(async (): Promise<SessionData> => {
    const [topic, session] = await Promise.all([getTopic(topicId), getSession(sessionId)]);
    return { topic, session };
  }, [topicId, sessionId]);
  const state = useLoaded(load);
  const router = useRouter();
  const [disagreements, setDisagreements] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function toggle(session: Session, key: string): Promise<void> {
    const current = disagreements ?? session.disagreements;
    const next = current.includes(key) ? current.filter((item) => item !== key) : [...current, key];
    setDisagreements(next);
    setError(null);
    setNotice(null);
    try {
      await setSessionDisagreements(session.id, next);
    } catch (error) {
      setError(errorMessage(error));
    }
  }

  async function removeSession(): Promise<void> {
    if (!window.confirm("Delete this check?")) return;
    await deleteSession(sessionId);
    router.push(`/t/${topicId}`);
  }

  /** One file with everything except the audio. Nothing is sent anywhere; the student keeps it or sends it themselves. */
  async function exportSession(session: Session, topic: Topic): Promise<void> {
    setError(null);
    try {
      await downloadJson(buildExport(session, topic), exportFileName(session, topic));
      setNotice("Saved as a file.");
    } catch (error) {
      setError(errorMessage(error));
    }
  }

  async function copyTranscript(session: Session): Promise<void> {
    setError(null);
    setNotice(null);
    try {
      await copyText(session.transcript);
      setNotice("Copied what you said, with your corrections.");
    } catch (error) {
      setError(`${errorMessage(error)} Select the text in the report instead.`);
    }
  }

  if (state.status === "loading") return <LoadingLine>Loading the check…</LoadingLine>;
  if (state.status === "error") {
    return (
      <Callout tone="bad" title="The check couldn't be loaded">
        <p>{state.message}</p>
      </Callout>
    );
  }
  const { topic, session } = state.data;
  if (!topic || !session) {
    return (
      <div>
        <Callout tone="warn" title="That check isn't in this browser">
          <p>Checks live in the browser they were made in.</p>
        </Callout>
        <ButtonLink href="/" className="mt-5">
          Home
        </ButtonLink>
      </div>
    );
  }

  const how =
    session.inputMode === "voice"
      ? `explained by voice${session.sttProvider ? ` (${session.sttProvider === "browser" ? "live browser recognition" : "recorded, then transcribed"})` : ""}`
      : "typed";

  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle eyebrow={<Link href={`/t/${topic.id}`} className="hover:text-ink">{topic.title}</Link>} title={`Check from ${formatDate(session.createdAt)}`}>
        <p className="text-sm capitalize text-ink-soft">
          {how} · {countWords(session.transcript)} words
        </p>
      </PageTitle>

      {error ? (
        <Callout tone="bad" className="mb-4">
          <p>{error}</p>
        </Callout>
      ) : null}

      {notice ? (
        <Callout tone="ok" className="mb-4">
          <p role="status">{notice}</p>
        </Callout>
      ) : null}

      {session.analysis ? (
        <ReportView
          result={session.analysis}
          disagreements={disagreements ?? session.disagreements}
          onToggleDisagreement={(key) => void toggle(session, key)}
        />
      ) : (
        <Callout tone="neutral" title="This explanation was never checked">
          <p>It was written down, but the check was cancelled or failed.</p>
        </Callout>
      )}

      <div className="mt-8 flex flex-wrap gap-3">
        <ButtonLink href={`/t/${topic.id}/explain`}>Explain again</ButtonLink>
        <ButtonLink href={`/t/${topic.id}`} variant="secondary">
          Back to topic
        </ButtonLink>
        <Button variant="secondary" onClick={() => void exportSession(session, topic)}>
          Export this check
        </Button>
        <Button variant="secondary" onClick={() => void copyTranscript(session)}>
          Copy what I said
        </Button>
        <Button variant="danger" onClick={() => void removeSession()}>
          Delete this check
        </Button>
      </div>
      <p className="mt-3 text-xs text-ink-faint">
        The export is one file with what you said, your notes and this report. It is saved in your downloads; nothing is
        sent anywhere unless you send it.
      </p>
    </div>
  );
}
