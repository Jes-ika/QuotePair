"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ReportView } from "@/components/ReportView";
import { Button, ButtonLink, Callout, LoadingLine, PageTitle, Spinner, cx } from "@/components/ui";
import { ApiRequestError } from "@/lib/api";
import { MAX_RECORDING_MS } from "@/lib/audio";
import { checkExplanation } from "@/lib/check";
import { loadConfig, type AppConfig } from "@/lib/client-config";
import { getTopic, newId, saveSession, saveTopic, setSessionDisagreements } from "@/lib/db";
import { browserSpeechIsWayOut, describeFailure, type Service } from "@/lib/failure-copy";
import { extractHotwords } from "@/lib/hotwords";
import { LIMITS } from "@/lib/limits";
import { MicRecorder, recordingToClips } from "@/lib/mic";
import { nextSchedule } from "@/lib/scheduler";
import { countWords } from "@/lib/segment";
import { browserSpeechSupported, LiveRecognizer, type LiveText } from "@/lib/speech";
import { transcribeClips } from "@/lib/stt";
import type { AnalysisResult, InputMode, Session } from "@/lib/types";
import { errorMessage, formatClock, useLoaded } from "@/lib/use-loaded";
import { countsOf } from "@/lib/verdict-copy";

type Step = "capture" | "review" | "checking" | "failed";
type Tab = "talk" | "type";

interface Voice {
  mode: "server" | "browser";
  /** Longest clip the speech service accepts, in seconds. */
  maxClipSeconds: number | null;
}

/** What the student produced before checking. `text` may have been corrected by them. */
interface Captured {
  text: string;
  original: string;
  inputMode: InputMode;
  sttProvider: string | null;
  audio: Blob | null;
}

interface Failure {
  error: ApiRequestError;
  service: Service;
}

/** Which way this browser can capture speech, if any. */
function chooseVoice(config: AppConfig | null, preferBrowser = false): Voice | null {
  const canRecord =
    typeof MediaRecorder !== "undefined" &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia);
  const server: Voice | null =
    config?.stt.available && canRecord ? { mode: "server", maxClipSeconds: config.stt.maxChunkSeconds } : null;
  const browser: Voice | null = browserSpeechSupported() ? { mode: "browser", maxClipSeconds: null } : null;
  return preferBrowser ? (browser ?? server) : (server ?? browser);
}

function describeMicError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
    return "Microphone access was blocked. Allow it in the address bar and try again.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") return "No microphone was found on this device.";
  if (name === "NotReadableError") return "The microphone is in use by another app. Close it and try again.";
  return errorMessage(error);
}

export function ExplainView({ topicId }: { topicId: string }) {
  const loadTopic = useCallback(() => getTopic(topicId), [topicId]);
  const topicState = useLoaded(loadTopic);
  const loadSettings = useCallback(() => loadConfig(), []);
  const configState = useLoaded(loadSettings);

  const [tab, setTab] = useState<Tab>("talk");
  const [step, setStep] = useState<Step>("capture");
  const [captured, setCaptured] = useState<Captured | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [disagreements, setDisagreements] = useState<string[]>([]);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  // Set once the student switches to this browser's own speech recognition
  // after the server's refused. It stays set: another refusal would cost them
  // another recording.
  const [preferBrowser, setPreferBrowser] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  // Leaving the page abandons a check in flight.
  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    if (step !== "checking") return;
    const started = Date.now();
    const timer = setInterval(() => setElapsedMs(Date.now() - started), 250);
    return () => clearInterval(timer);
  }, [step]);

  function restart(): void {
    abortRef.current?.abort();
    setResult(null);
    setCaptured(null);
    setSessionId(null);
    setDisagreements([]);
    setFailure(null);
    setElapsedMs(0);
    setStep("capture");
  }

  async function runCheck(attempt: Captured): Promise<void> {
    if (topicState.status !== "ready" || !topicState.data) return;
    setStep("checking");
    setElapsedMs(0);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const analysis = await checkExplanation(
        {
          topicTitle: topicState.data.title,
          transcript: attempt.text,
          notes: topicState.data.notes,
        },
        controller.signal,
      );
      const session: Session = {
        id: newId(),
        topicId,
        createdAt: Date.now(),
        inputMode: attempt.inputMode,
        sttProvider: attempt.sttProvider,
        transcriptOriginal: attempt.original,
        transcript: attempt.text,
        analysis,
        disagreements: [],
        audio: attempt.audio,
      };
      // A full disk must not cost the student the report they just paid for.
      await saveSession(session).catch(() => undefined);
      // Schedule the next check: a clean one moves it further out, any flag brings it back.
      await saveTopic({
        ...topicState.data,
        ...nextSchedule(topicState.data, countsOf(analysis).flagged, Date.now()),
        updatedAt: Date.now(),
      }).catch(() => undefined);
      setSessionId(session.id);
      setResult(analysis);
      setFailure(null);
    } catch (error) {
      if (controller.signal.aborted) {
        setStep("review");
        return;
      }
      setFailure({
        error:
          error instanceof ApiRequestError
            ? error
            : new ApiRequestError(errorMessage(error), "unknown", 0),
        service: "grader",
      });
      setStep("failed");
    }
  }

  function handleCaptured(next: Captured): void {
    setCaptured(next);
    if (next.inputMode === "typed") void runCheck(next);
    else setStep("review");
  }

  async function toggleDisagreement(key: string): Promise<void> {
    if (!sessionId) return;
    const next = disagreements.includes(key) ? disagreements.filter((k) => k !== key) : [...disagreements, key];
    setDisagreements(next);
    await setSessionDisagreements(sessionId, next).catch(() => undefined);
  }

  if (topicState.status === "loading") return <LoadingLine>Loading the topic…</LoadingLine>;
  if (topicState.status === "error") {
    return (
      <Callout tone="bad" title="The topic couldn't be loaded">
        <p>{topicState.message}</p>
      </Callout>
    );
  }
  const topic = topicState.data;
  if (!topic) return <MissingTopic />;

  const config = configState.status === "ready" ? configState.data : null;
  const voice = chooseVoice(config, preferBrowser);

  if (result) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageTitle eyebrow={topic.title} title="Your check">
          <p className="text-sm text-ink-soft">
            Saved in this browser.
            {sessionId ? (
              <>
                {" "}
                <Link href={`/t/${topicId}/s/${sessionId}`} className="underline decoration-line underline-offset-2 hover:text-ink">
                  Link to this check
                </Link>
              </>
            ) : null}
          </p>
        </PageTitle>
        <ReportView
          result={result}
          disagreements={disagreements}
          onToggleDisagreement={sessionId ? toggleDisagreement : undefined}
        />
        <div className="mt-8 flex flex-wrap gap-3">
          <Button onClick={restart}>Explain again</Button>
          <ButtonLink href={`/t/${topicId}`} variant="secondary">
            Back to topic
          </ButtonLink>
        </div>
      </div>
    );
  }

  const heading =
    step === "review"
      ? "Check the transcript"
      : step === "checking"
        ? "Checking your explanation"
        : step === "failed"
          ? "The check didn't go through"
          : "Explain it from memory";

  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle eyebrow={<Link href={`/t/${topicId}`} className="hover:text-ink">{topic.title}</Link>} title={heading} />

      {step === "checking" ? (
        <div className="rounded-xl border border-line bg-card px-6 py-12 text-center">
          <Spinner className="mx-auto h-8 w-8 text-note" />
          <p className="mt-4 font-medium text-ink">The grader is reading your explanation and your notes.</p>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-soft">
            Both are split into numbered lines, the grader points at the lines behind each point, and every citation
            is verified. This usually takes 10 to 30 seconds, longer for long notes.
          </p>
          <p className="tnum mt-4 text-xs text-ink-faint">{formatClock(elapsedMs)} elapsed</p>
          <Button variant="ghost" className="mt-3" onClick={() => abortRef.current?.abort()}>
            Cancel
          </Button>
        </div>
      ) : step === "failed" && failure && captured ? (
        <div>
          <FailureSection failure={failure} onRetry={() => void runCheck(captured)} onRestart={restart} />
        </div>
      ) : step === "review" && captured ? (
        <ReviewSection captured={captured} onCheck={(attempt) => void runCheck(attempt)} onRestart={restart} />
      ) : (
        <CaptureSection
          topic={topic}
          voice={voice}
          configLoaded={configState.status !== "loading"}
          graderMissing={configState.status === "ready" && configState.data.grader === "none"}
          tab={tab}
          onTab={setTab}
          onCaptured={handleCaptured}
          onUseBrowserSpeech={
            voice?.mode === "server" && browserSpeechSupported() ? () => setPreferBrowser(true) : undefined
          }
        />
      )}
    </div>
  );
}

function MissingTopic() {
  return (
    <div>
      <Callout tone="warn" title="That topic isn't in this browser">
        <p>Topics live in the browser they were created in. Add the notes again to check an explanation.</p>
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

// ---------------------------------------------------------------------------
// Capture
// ---------------------------------------------------------------------------

function CaptureSection({
  topic,
  voice,
  configLoaded,
  graderMissing,
  tab,
  onTab,
  onCaptured,
  onUseBrowserSpeech,
}: {
  topic: { notes: string };
  voice: Voice | null;
  configLoaded: boolean;
  graderMissing: boolean;
  tab: Tab;
  onTab: (tab: Tab) => void;
  onCaptured: (captured: Captured) => void;
  /** Offered when the browser has its own speech recognizer to fall back on. */
  onUseBrowserSpeech?: () => void;
}) {
  const active: Tab = tab === "talk" && !voice ? "type" : tab;

  return (
    <div>
      {graderMissing ? (
        <Callout tone="warn" title="No grader is configured" className="mb-4">
          <p>This deployment has no model key, so an explanation can&apos;t be checked yet.</p>
        </Callout>
      ) : null}
      <Callout tone="neutral" className="mb-5">
        <p>
          Explain from memory, as if teaching a friend. Don&apos;t look at your notes: you&apos;ll compare afterwards.
          One to two minutes is plenty.
        </p>
      </Callout>

      <div role="tablist" className="mb-6 flex gap-1 border-b border-line">
        <TabButton active={active === "talk"} disabled={!voice} onClick={() => onTab("talk")}>
          Talk
        </TabButton>
        <TabButton active={active === "type"} onClick={() => onTab("type")}>
          Type
        </TabButton>
        {!voice && configLoaded ? (
          <p className="ml-auto self-center pb-2 text-xs text-ink-faint">Speech isn&apos;t available in this browser</p>
        ) : null}
      </div>

      {active === "talk" && voice ? (
        <TalkCapture
          voice={voice}
          notes={topic.notes}
          onCaptured={onCaptured}
          onTyping={() => onTab("type")}
          onUseBrowserSpeech={onUseBrowserSpeech}
        />
      ) : (
        <TypeCapture onCaptured={onCaptured} />
      )}
    </div>
  );
}

function TabButton({
  active,
  disabled,
  onClick,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        "-mb-px cursor-pointer border-b-2 px-4 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40",
        active ? "border-ink text-ink" : "border-transparent text-ink-soft hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

const TEXTAREA =
  "w-full resize-y rounded-lg border border-line bg-card px-3.5 py-3 text-ink placeholder:text-ink-faint focus:border-note";

function TypeCapture({ onCaptured }: { onCaptured: (captured: Captured) => void }) {
  const [text, setText] = useState("");
  const ready = text.trim().length >= LIMITS.transcriptMin;

  return (
    <div>
      <label htmlFor="qp-typed" className="sr-only">
        Your explanation
      </label>
      <textarea
        id="qp-typed"
        autoFocus
        rows={12}
        maxLength={LIMITS.transcriptMax}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="Explain the topic here, as if teaching a friend…"
        className={TEXTAREA}
      />
      <div className="mt-2 flex justify-between text-xs text-ink-faint">
        <span className="tnum">{countWords(text)} words</span>
        <span className="tnum">
          {text.length} / {LIMITS.transcriptMax}
        </span>
      </div>
      <Button
        size="lg"
        className="mt-4"
        disabled={!ready}
        onClick={() => {
          const trimmed = text.trim();
          onCaptured({ text: trimmed, original: trimmed, inputMode: "typed", sttProvider: null, audio: null });
        }}
      >
        Check my explanation
      </Button>
      {!ready ? (
        <p className="mt-3 text-xs text-ink-faint">
          Write at least {LIMITS.transcriptMin} characters to check.
        </p>
      ) : null}
    </div>
  );
}

type TalkPhase = "idle" | "starting" | "recording" | "processing";

export function TalkCapture({
  voice,
  notes,
  onCaptured,
  onTyping,
  onUseBrowserSpeech,
}: {
  voice: Voice;
  notes: string;
  onCaptured: (captured: Captured) => void;
  onTyping: () => void;
  onUseBrowserSpeech?: () => void;
}) {
  const [phase, setPhase] = useState<TalkPhase>("idle");
  const [startedAt, setStartedAt] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [live, setLive] = useState<LiveText>({ text: "", listening: false });
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const recorderRef = useRef<MicRecorder | null>(null);
  const liveRef = useRef<LiveRecognizer | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  /** Bumped whenever an attempt to open the microphone is abandoned. */
  const attemptRef = useRef(0);

  // Release the microphone and any upload if the student leaves mid-recording.
  useEffect(
    () => () => {
      attemptRef.current += 1;
      if (recorderRef.current?.recording) recorderRef.current.stop().catch(() => undefined);
      liveRef.current?.stop();
      abortRef.current?.abort();
    },
    [],
  );

  useEffect(() => {
    if (phase !== "recording") return;
    const timer = setInterval(() => setElapsed(Date.now() - startedAt), 250);
    return () => clearInterval(timer);
  }, [phase, startedAt]);

  function failSpeech(error: unknown): void {
    abortRef.current?.abort();
    const apiError =
      error instanceof ApiRequestError ? error : new ApiRequestError(errorMessage(error), "speech_failed", 0);
    setFailure({ error: apiError, service: "speech" });
    setPhase("idle");
    setProgress(null);
  }

  async function start(): Promise<void> {
    setFailure(null);
    const at = Date.now();
    setStartedAt(at);
    setElapsed(0);
    const attempt = ++attemptRef.current;

    if (voice.mode === "browser") {
      const recognizer = new LiveRecognizer(setLive, (message) => {
        setFailure({ error: new ApiRequestError(message, "speech_failed", 0), service: "speech" });
        setPhase("idle");
      });
      liveRef.current = recognizer;
      setPhase("recording");
      recognizer.start();
      return;
    }

    setPhase("starting");
    const recorder = new MicRecorder(setLevel, setElapsed, () => void finish());
    try {
      await recorder.start();
      if (attempt !== attemptRef.current) {
        // The student gave up waiting for the microphone: release it at once.
        recorder.stop().catch(() => undefined);
        return;
      }
      recorderRef.current = recorder;
      setPhase("recording");
    } catch (error) {
      if (attempt !== attemptRef.current) return;
      setFailure({ error: new ApiRequestError(describeMicError(error), "microphone", 0), service: "speech" });
      setPhase("idle");
    }
  }

  async function finish(): Promise<void> {
    if (voice.mode === "browser") {
      const text = liveRef.current?.stop() ?? "";
      liveRef.current = null;
      setPhase("idle");
      if (!text.trim()) {
        setFailure({ error: new ApiRequestError("Nothing was picked up. Try again, closer to the microphone.", "empty", 0), service: "speech" });
        return;
      }
      onCaptured({ text, original: text, inputMode: "voice", sttProvider: "browser", audio: null });
      return;
    }

    const recorder = recorderRef.current;
    if (!recorder?.recording) return;
    recorderRef.current = null;
    try {
      const recording = await recorder.stop();
      setPhase("processing");
      setProgress(null);
      const controller = new AbortController();
      abortRef.current = controller;
      const { clips } = await recordingToClips(recording.blob, voice.maxClipSeconds);
      const text = await transcribeClips(clips, {
        hotwords: extractHotwords(notes),
        signal: controller.signal,
        onProgress: (done, total) => setProgress({ done, total }),
      });
      abortRef.current = null;
      setPhase("idle");
      if (!text.trim()) {
        setFailure({ error: new ApiRequestError("Nothing was picked up. Try again, closer to the microphone.", "empty", 0), service: "speech" });
        return;
      }
      onCaptured({ text, original: text, inputMode: "voice", sttProvider: "server", audio: recording.blob });
    } catch (error) {
      failSpeech(error);
    }
  }

  function cancel(): void {
    // Any microphone request still waiting on permission is now void.
    attemptRef.current += 1;
    liveRef.current?.stop();
    liveRef.current = null;
    if (recorderRef.current?.recording) {
      const recorder = recorderRef.current;
      recorderRef.current = null;
      recorder.stop().catch(() => undefined);
    }
    setPhase("idle");
    setProgress(null);
  }

  const copy = failure ? describeFailure(failure.error, failure.service) : null;
  const recording = phase === "recording";
  const limit = formatClock(MAX_RECORDING_MS);

  return (
    <div>
      {phase === "processing" ? (
        <div className="py-8 text-center">
          <Spinner className="mx-auto h-8 w-8 text-note" />
          <p className="mt-4 font-medium text-ink">
            {progress ? `Transcribing… part ${progress.done} of ${progress.total}` : "Preparing the recording…"}
          </p>
          <p className="mt-1 text-sm text-ink-soft">Sent as short clips so no word is cut.</p>
          <Button variant="ghost" className="mt-3" onClick={() => abortRef.current?.abort()}>
            Cancel
          </Button>
        </div>
      ) : (
        <div className="text-center">
          <button
            type="button"
            onClick={() => {
              if (phase === "starting") return;
              if (recording) void finish();
              else void start();
            }}
            aria-label={recording ? "Stop recording" : "Start recording"}
            className={cx(
              "relative mx-auto flex h-28 w-28 cursor-pointer items-center justify-center rounded-full transition-transform",
              recording
                ? "bg-bad-soft ring-2 ring-bad/40 hover:scale-105 active:scale-95"
                : "bg-ink text-paper hover:scale-105 active:scale-95",
              phase === "starting" && "opacity-70",
            )}
          >
            {recording ? (
              <>
                <span
                  aria-hidden="true"
                  className={cx("absolute inset-0 rounded-full bg-bad/25", voice.mode === "browser" && "recording-dot")}
                  style={voice.mode === "server" ? { opacity: 0.25 + level * 0.7, transform: `scale(${1 + level * 0.12})` } : undefined}
                />
                <span className="tnum relative font-serif text-2xl text-bad">{formatClock(elapsed)}</span>
              </>
            ) : (
              <MicIcon />
            )}
          </button>

          <p className="mt-4 font-medium text-ink">
            {phase === "starting" ? "Opening the microphone…" : recording ? "Listening. Tap the timer when you're done." : "Tap, then explain from memory"}
          </p>
          <p className="mt-1 text-sm text-ink-soft">Up to {limit}. {voice.mode === "server" ? "Transcribed when you stop." : "Your words appear as you speak."}</p>

          {recording && voice.mode === "browser" ? (
            <p className="mx-auto mt-5 min-h-24 max-w-xl text-left font-serif text-base leading-relaxed whitespace-pre-wrap text-ink">
              {live.text}
              <span aria-hidden="true" className="ml-0.5 inline-block h-4 w-0.5 translate-y-0.5 bg-ink animate-pulse" />
            </p>
          ) : null}

          {recording || phase === "starting" ? (
            <Button variant="ghost" className="mt-3" onClick={cancel}>
              Cancel
            </Button>
          ) : null}
        </div>
      )}

      {copy && failure ? (
        <div className="mt-6">
          <Callout tone="bad" title={copy.title}>
            <p>{copy.body}</p>
            <p className="mt-2 text-xs text-ink-faint">Server code: {failure.error.code}</p>
          </Callout>
          <div className="mt-4 flex flex-wrap justify-center gap-3">
            {copy.retry ? (
              <Button variant="secondary" onClick={() => void start()}>
                Try again
              </Button>
            ) : null}
            {onUseBrowserSpeech && browserSpeechIsWayOut(failure.error) ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setFailure(null);
                  onUseBrowserSpeech();
                }}
              >
                Use this browser&apos;s speech recognition
              </Button>
            ) : null}
            <Button variant="secondary" onClick={onTyping}>
              Type it instead
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-9 w-9" aria-hidden="true" focusable="false">
      <path
        d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M6 11a6 6 0 0 0 12 0M12 17v4M9 21h6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Review
// ---------------------------------------------------------------------------

function ReviewSection({
  captured,
  onCheck,
  onRestart,
}: {
  captured: Captured;
  onCheck: (attempt: Captured) => void;
  onRestart: () => void;
}) {
  const [draft, setDraft] = useState(captured.text);
  const changed = draft !== captured.original;
  const ready = draft.trim().length >= LIMITS.transcriptMin;

  return (
    <div>
      <p className="text-sm leading-relaxed text-ink-soft">
        Speech recognition mishears names and technical terms. Correct anything wrong before checking: what is
        written here is what gets checked.
      </p>
      <label htmlFor="qp-review" className="sr-only">
        What you said
      </label>
      <textarea
        id="qp-review"
        rows={12}
        maxLength={LIMITS.transcriptMax}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        className={cx(TEXTAREA, "mt-4 font-serif text-base")}
      />
      <div className="mt-2 flex items-center justify-between text-xs text-ink-faint">
        <span className="tnum">{countWords(draft)} words</span>
        {changed ? (
          <button type="button" onClick={() => setDraft(captured.original)} className="cursor-pointer underline underline-offset-2 hover:text-ink">
            Reset to what was heard
          </button>
        ) : null}
      </div>
      <div className="mt-5 flex flex-wrap gap-3">
        <Button size="lg" disabled={!ready} onClick={() => onCheck({ ...captured, text: draft.trim() })}>
          Check my explanation
        </Button>
        <Button variant="secondary" size="lg" onClick={onRestart}>
          Record again
        </Button>
      </div>
      {!ready ? <p className="mt-3 text-xs text-ink-faint">At least {LIMITS.transcriptMin} characters are needed.</p> : null}
    </div>
  );
}

function FailureSection({
  failure,
  onRetry,
  onRestart,
}: {
  failure: Failure;
  onRetry: () => void;
  onRestart: () => void;
}) {
  const copy = describeFailure(failure.error, failure.service);
  return (
    <div>
      <Callout tone="bad" title={copy.title}>
        <p>{copy.body}</p>
        <p className="mt-2 text-xs text-ink-faint">Server code: {failure.error.code}</p>
      </Callout>
      <div className="mt-5 flex flex-wrap gap-3">
        {copy.retry ? <Button onClick={onRetry}>Try again</Button> : null}
        <Button variant="secondary" onClick={onRestart}>
          Start over
        </Button>
      </div>
    </div>
  );
}
