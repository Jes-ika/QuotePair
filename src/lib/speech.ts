/**
 * The browser's own live speech recognition (the Web Speech API). Chrome,
 * Edge and Safari have it; Firefox does not. It only works while the
 * microphone is open, so it is the alternative to recording, not a fallback
 * for an existing recording.
 */

export interface SpokenResult {
  isFinal: boolean;
  length: number;
  [index: number]: { transcript: string };
}

export interface ResultEvent {
  resultIndex: number;
  results: ArrayLike<SpokenResult>;
}

interface ErrorEvent {
  error: string;
}

/** The part of the SpeechRecognition interface QuotePair uses. */
export interface Recognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: ResultEvent) => void) | null;
  onend: ((event: unknown) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

export type RecognizerConstructor = new () => Recognizer;

function findRecognizerConstructor(): RecognizerConstructor | null {
  if (typeof window === "undefined") return null;
  const scope = window as unknown as {
    SpeechRecognition?: RecognizerConstructor;
    webkitSpeechRecognition?: RecognizerConstructor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

export const browserSpeechSupported = (): boolean => findRecognizerConstructor() !== null;

export interface LiveText {
  text: string;
  listening: boolean;
}

export interface LiveRecognizerOptions {
  lang?: string;
  /** Defaults to the browser's own recognizer; tests pass a fake. */
  ctor?: RecognizerConstructor | null;
}

export class LiveRecognizer {
  private recognizer: Recognizer | null = null;
  /** Phrases by result index. A phrase is first interim, then final. */
  private phrases: string[] = [];
  private stopped = true;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  private readonly lang: string;
  private readonly ctor: RecognizerConstructor | null;

  constructor(
    private readonly onUpdate: (state: LiveText) => void,
    private readonly onFailure: (message: string) => void,
    options: LiveRecognizerOptions = {},
  ) {
    this.lang = options.lang ?? (typeof navigator === "undefined" ? "en-US" : navigator.language || "en-US");
    this.ctor = options.ctor === undefined ? findRecognizerConstructor() : options.ctor;
  }

  /** Everything recognized so far: finished phrases plus the phrase in progress. */
  get text(): string {
    return this.phrases.filter(Boolean).join(" ");
  }

  start(): void {
    if (!this.ctor) {
      this.onFailure("This browser has no built-in speech recognition. Try typing instead.");
      return;
    }
    const recognizer = new this.ctor();
    recognizer.lang = this.lang;
    recognizer.continuous = true;
    recognizer.interimResults = true;
    recognizer.maxAlternatives = 1;

    // The browser reports a phrase first as interim text and later as final
    // text at the same index, so each phrase is stored by index and replaced.
    recognizer.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result) this.phrases[i] = (result[0]?.transcript ?? "").trim();
      }
      this.emit();
    };

    recognizer.onerror = (event) => {
      // "no-speech" and "aborted" are followed by onend, which handles restart.
      if (event.error === "no-speech" || event.error === "aborted") return;
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        this.stopped = true;
        this.onFailure("Microphone access was blocked. Allow it in the address bar and try again.");
        this.emit();
        return;
      }
      this.failures += 1;
    };

    recognizer.onend = () => {
      if (this.stopped) {
        this.emit();
        return;
      }
      // Chrome stops on its own after a while, so start it again on the same
      // microphone, keeping what was recognized.
      this.restartTimer = setTimeout(() => {
        if (this.stopped) return;
        if (this.failures >= 3) {
          this.stopped = true;
          this.onFailure("Speech recognition kept dropping out. You can type your explanation instead.");
          this.emit();
          return;
        }
        try {
          recognizer.start();
        } catch {
          // already started
        }
      }, 150);
    };

    this.recognizer = recognizer;
    this.stopped = false;
    try {
      recognizer.start();
    } catch {
      // already started
    }
    this.emit();
  }

  /** Stops listening and returns everything recognized so far. */
  stop(): string {
    this.stopped = true;
    if (this.restartTimer !== null) clearTimeout(this.restartTimer);
    try {
      this.recognizer?.stop();
    } catch {
      // not running
    }
    const text = this.text;
    this.recognizer = null;
    this.emit();
    return text;
  }

  private emit(): void {
    this.onUpdate({ text: this.text, listening: !this.stopped });
  }
}
