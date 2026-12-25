import type { DroppedVerdict, VerifiedVerdict } from "./verdicts";

/** One message in a chat request. */
export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** What a chat model returns for one request. */
export interface ChatTurn {
  text: string;
  promptTokens?: number;
  completionTokens?: number;
}

/** Anything that can grade: the HTTP model, or the mock used in tests and demos. */
export interface ChatModel {
  readonly name: string;
  complete(messages: ChatMessage[], opts?: { json?: boolean; maxTokens?: number }): Promise<ChatTurn>;
}

export type RepairKind = "none" | "format" | "citations";

/** The full result of checking one explanation. Stored on the session, shown on the report. */
export interface AnalysisResult {
  verdicts: VerifiedVerdict[];
  dropped: DroppedVerdict[];
  summary: string;
  /** The numbered lines: t = what the student said, n = their notes. */
  units: { t: string[]; n: string[] };
  meta: {
    model: string;
    calls: number;
    repair: RepairKind;
    invalidItems: number;
    promptTokens: number;
    completionTokens: number;
    durationMs: number;
  };
}

export interface Topic {
  id: string;
  title: string;
  notes: string;
  createdAt: number;
  updatedAt: number;
  /** True for the sample topics offered on the home page. */
  seed?: boolean;
  /** Leitner box after the last check, 1 to 5. Absent before the first check. */
  box?: number;
  /** When to explain this topic again, set after each check. See scheduler.ts. */
  dueAt?: number;
}

export type InputMode = "voice" | "typed";

export interface Session {
  id: string;
  topicId: string;
  createdAt: number;
  inputMode: InputMode;
  /** Which speech recognizer produced the transcript, for voice sessions. */
  sttProvider?: string | null;
  transcriptOriginal: string;
  /** The transcript after the student corrected it. */
  transcript: string;
  analysis: AnalysisResult | null;
  /** Verdicts the student marked as wrong: `${kind}:${concept}`. Feeds the accuracy report. */
  disagreements: string[];
  audio?: Blob | null;
}
