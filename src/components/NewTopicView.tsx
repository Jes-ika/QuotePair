"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { newId, saveTopic } from "@/lib/db";
import { LIMITS } from "@/lib/limits";
import { extractPdfText } from "@/lib/pdf";
import { countWords, segmentText } from "@/lib/segment";
import type { Topic } from "@/lib/types";
import { errorMessage } from "@/lib/use-loaded";
import { Button, ButtonLink, Callout, PageTitle } from "./ui";

const ACCEPTED = ".txt,.md,.markdown,.pdf,text/plain,text/markdown,application/pdf";
const MAX_FILE_BYTES = 400_000;
/** A PDF is mostly fonts and layout, so it is allowed to be far larger than the text it holds. */
const MAX_PDF_BYTES = 30_000_000;

const isPdf = (file: File): boolean => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

export function NewTopicView() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const words = countWords(notes);
  // The same count the server makes, so a topic can never be saved that a check would refuse.
  const lines = notes.trim() ? segmentText(notes).length : 0;
  const tooLong = lines > LIMITS.notesMaxLines;
  const ready = title.trim().length > 0 && notes.trim().length >= LIMITS.notesMin && !tooLong;

  async function save(): Promise<void> {
    if (!ready || saving) return;
    setSaving(true);
    setError(null);
    try {
      const now = Date.now();
      const topic: Topic = {
        id: newId(),
        title: title.trim(),
        notes: notes.trim(),
        createdAt: now,
        updatedAt: now,
      };
      await saveTopic(topic);
      router.push(`/t/${topic.id}`);
    } catch (error) {
      setError(errorMessage(error));
      setSaving(false);
    }
  }

  async function readFile(file: File | undefined): Promise<void> {
    if (!file) return;
    setError(null);
    setReading(isPdf(file) ? "Reading the PDF…" : null);
    try {
      if (file.size > (isPdf(file) ? MAX_PDF_BYTES : MAX_FILE_BYTES)) {
        throw new Error(isPdf(file) ? "That PDF is too large (over 30 MB)." : "That file is too large. Notes can be at most 60,000 characters.");
      }
      // The file is read here in the tab; it is not sent anywhere.
      const text = isPdf(file) ? (await extractPdfText(await file.arrayBuffer())).lines.join("\n") : (await file.text()).slice(0, LIMITS.notesMax);
      if (!text.trim()) {
        throw new Error(
          "That PDF has no text to read. It is probably scanned pages or photos, which can't be read yet. Paste or type the notes instead.",
        );
      }
      setNotes(text.slice(0, LIMITS.notesMax));
      if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, ""));
    } catch (error) {
      setError(isPdf(file) ? `That PDF couldn't be read. ${errorMessage(error)}` : errorMessage(error));
    } finally {
      setReading(null);
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle eyebrow="New topic" title="Add the notes you actually study from">
        <p className="text-sm leading-relaxed text-ink-soft">
          Your explanation is checked against these notes and nothing else, so paste the version you will be examined
          on. Plain text, a .txt / .md file, or a PDF with selectable text. Files are read in this tab and not sent
          anywhere.
        </p>
      </PageTitle>

      {error ? (
        <Callout tone="bad" title="That didn't work" className="mb-4">
          <p>{error}</p>
        </Callout>
      ) : null}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label htmlFor="qp-title" className="block text-sm font-medium text-ink">
          Topic
        </label>
        <input
          id="qp-title"
          autoFocus
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="e.g. Photosynthesis, Paging and segmentation, Big-O notation"
          className="mt-1.5 w-full rounded-lg border border-line bg-card px-3.5 py-2.5 text-ink placeholder:text-ink-faint focus:border-note"
        />

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="qp-notes" className="block text-sm font-medium text-ink">
            Notes
          </label>
          <div className="flex items-center gap-3 text-xs text-ink-soft">
            <span className="tnum">
              {lines} / {LIMITS.notesMaxLines} lines · {words} words
            </span>
            <button
              type="button"
              disabled={reading !== null}
              onClick={() => fileInput.current?.click()}
              className="cursor-pointer rounded-md border border-line px-2.5 py-1 text-ink-soft transition-colors hover:border-ink-faint hover:text-ink disabled:cursor-wait disabled:opacity-60"
            >
              {reading ?? "Load a file"}
            </button>
            <input
              ref={fileInput}
              type="file"
              accept={ACCEPTED}
              className="sr-only"
              onChange={(event) => {
                void readFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </div>
        </div>
        <textarea
          id="qp-notes"
          rows={16}
          maxLength={LIMITS.notesMax}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder={"One idea per line works best:\n- Occurs in the chloroplasts\n- Chlorophyll absorbs light energy\n…"}
          className="mt-1.5 w-full resize-y rounded-lg border border-line bg-card px-3.5 py-3 font-serif text-base text-ink placeholder:font-sans placeholder:text-sm placeholder:text-ink-faint focus:border-note"
        />
        <p className="mt-2 text-xs text-ink-faint">
          Each line becomes one numbered line on the report, so keep one idea per line where you can. One check covers{" "}
          {LIMITS.notesMaxLines} lines: about one lecture topic.
        </p>
        {tooLong ? (
          <Callout tone="warn" title="These notes are too long for one check" className="mt-3">
            <p>
              They come to {lines} numbered lines and one check covers {LIMITS.notesMaxLines}. Split them into two
              topics, by section or lecture, and check each one on its own.
            </p>
          </Callout>
        ) : null}

        <div className="mt-6 flex flex-wrap gap-3">
          <Button type="submit" size="lg" disabled={!ready || saving}>
            {saving ? "Saving…" : "Save and start explaining"}
          </Button>
          <ButtonLink href="/" variant="secondary" size="lg">
            Cancel
          </ButtonLink>
        </div>
      </form>
    </div>
  );
}
