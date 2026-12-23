/**
 * Getting one check out of the browser. There are no accounts and no server
 * storage, so a student who wants to keep a check, show it to a teacher, or
 * send it to a study organiser needs it as a file.
 */

import type { Session, Topic } from "./types";

/** The file `tools/eval.ts` reads: what was said, what it was checked against, and what came back. */
export interface ExportFile {
  format: 1;
  exportedAt: string;
  topic: { title: string; notes: string };
  session: {
    id: string;
    createdAt: number;
    inputMode: Session["inputMode"];
    sttProvider: string | null | undefined;
    transcriptOriginal: string;
    transcript: string;
    analysis: Session["analysis"];
    disagreements: string[];
  };
}

/** Everything except the audio, which is large and nothing downstream reads. */
export function buildExport(session: Session, topic: Topic, exportedAt = new Date()): ExportFile {
  return {
    format: 1,
    exportedAt: exportedAt.toISOString(),
    topic: { title: topic.title, notes: topic.notes },
    session: {
      id: session.id,
      createdAt: session.createdAt,
      inputMode: session.inputMode,
      sttProvider: session.sttProvider,
      transcriptOriginal: session.transcriptOriginal,
      transcript: session.transcript,
      analysis: session.analysis,
      disagreements: session.disagreements,
    },
  };
}

const pad = (n: number): string => String(n).padStart(2, "0");

/** `quotepair-photosynthesis-20261224-0136.json`: sorts by topic, then by when it was checked. */
export function exportFileName(session: Session, topic: Topic): string {
  const at = new Date(session.createdAt);
  const slug = topic.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const stamp = `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}`;
  return `quotepair-${slug || "topic"}-${stamp}.json`;
}

/** Saves `value` as a file, the way a link with a download name does. */
export async function downloadJson(value: unknown, filename: string): Promise<void> {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    // The browser reads the URL after the click returns; revoking at once can cancel the download.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** Puts text on the clipboard. Rejects with a plain reason when the browser refuses, so the caller can say what to do instead. */
export async function copyText(text: string): Promise<void> {
  try {
    if (!navigator.clipboard?.writeText) throw new Error("no clipboard API");
    await navigator.clipboard.writeText(text);
  } catch (cause) {
    // The browser's own wording is for the console; the student needs to know what to do instead.
    console.warn("[quotepair] clipboard refused", cause);
    throw new Error("This browser didn't allow copying.");
  }
}
