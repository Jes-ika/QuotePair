import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  browserSpeechSupported,
  LiveRecognizer,
  type Recognizer,
  type ResultEvent,
  type SpokenResult,
} from "./speech";

/** A stand-in for the browser's SpeechRecognition that the test drives by hand. */
class FakeRecognizer implements Recognizer {
  static instances: FakeRecognizer[] = [];
  lang = "";
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onresult: ((event: ResultEvent) => void) | null = null;
  onend: ((event: unknown) => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  starts = 0;
  stops = 0;
  /** Every result so far, by index, as the real API reports them. */
  private results: SpokenResult[] = [];

  constructor() {
    FakeRecognizer.instances.push(this);
  }
  start(): void {
    this.starts += 1;
  }
  stop(): void {
    this.stops += 1;
  }
  abort(): void {}
  /** Reports phrases starting at result index `from`, as the browser does. */
  hear(from: number, ...phrases: { text: string; final: boolean }[]): void {
    phrases.forEach((phrase, offset) => {
      this.results[from + offset] = { isFinal: phrase.final, length: 1, 0: { transcript: phrase.text } };
    });
    this.onresult?.({ resultIndex: from, results: this.results });
  }
  end(): void {
    this.onend?.({});
  }
  fail(error: string): void {
    this.onerror?.({ error });
  }
}

const result = (text: string, final: boolean) => ({ text, final });

beforeEach(() => {
  FakeRecognizer.instances = [];
});

afterEach(() => {
  vi.useRealTimers();
});

function make(options: { ctor?: typeof FakeRecognizer | null; lang?: string } = {}) {
  const updates: { text: string; listening: boolean }[] = [];
  const failures: string[] = [];
  const recognizer = new LiveRecognizer(
    (state) => updates.push(state),
    (message) => failures.push(message),
    { ctor: options.ctor === undefined ? FakeRecognizer : options.ctor, lang: options.lang },
  );
  return { recognizer, updates, failures, last: () => updates.at(-1)! };
}

describe("browserSpeechSupported", () => {
  it("is false where there is no window", () => {
    expect(browserSpeechSupported()).toBe(false);
  });

  it("finds the browser's recognizer under either name", () => {
    vi.stubGlobal("window", { webkitSpeechRecognition: FakeRecognizer });
    expect(browserSpeechSupported()).toBe(true);
    vi.stubGlobal("window", { SpeechRecognition: FakeRecognizer });
    expect(browserSpeechSupported()).toBe(true);
    vi.stubGlobal("window", {});
    expect(browserSpeechSupported()).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe("LiveRecognizer", () => {
  it("configures and starts the browser recognizer", () => {
    const { recognizer } = make({ lang: "en-IN" });
    recognizer.start();
    const fake = FakeRecognizer.instances.at(-1)!;
    expect(fake.lang).toBe("en-IN");
    expect(fake.continuous).toBe(true);
    expect(fake.interimResults).toBe(true);
    expect(fake.starts).toBe(1);
  });

  it("builds the text from interim and finished phrases", () => {
    const { recognizer, last } = make();
    recognizer.start();
    const fake = FakeRecognizer.instances[0]!;
    expect(last()).toEqual({ text: "", listening: true });

    fake.hear(0, result("okay so phot", false));
    expect(last()).toMatchObject({ text: "okay so phot", listening: true });

    // the same phrase is reported again, finished, at the same index
    fake.hear(0, result("Okay, so photosynthesis", true));
    expect(last().text).toBe("Okay, so photosynthesis");

    fake.hear(1, result("happens in the", false));
    expect(last().text).toBe("Okay, so photosynthesis happens in the");
  });

  it("starts again when the browser stops it on its own, keeping what it heard", () => {
    vi.useFakeTimers();
    const { recognizer, last } = make();
    recognizer.start();
    const fake = FakeRecognizer.instances[0]!;
    fake.hear(0, result("first phrase", true));
    fake.end();
    expect(last()).toMatchObject({ text: "first phrase", listening: true });
    expect(fake.starts).toBe(1);

    vi.advanceTimersByTime(200);
    expect(fake.starts).toBe(2);
  });

  it("stops cleanly and returns everything heard", () => {
    vi.useFakeTimers();
    const { recognizer, last } = make();
    recognizer.start();
    const fake = FakeRecognizer.instances[0]!;
    fake.hear(0, result("all of it", true), result(" so far", false));

    expect(recognizer.stop()).toBe("all of it so far");
    expect(fake.stops).toBe(1);
    expect(last()).toEqual({ text: "all of it so far", listening: false });

    fake.end(); // the browser confirms the stop afterwards
    vi.advanceTimersByTime(1000);
    expect(fake.starts).toBe(1); // and it is not restarted
  });

  it("does not restart if stopped during the restart pause", () => {
    vi.useFakeTimers();
    const { recognizer } = make();
    recognizer.start();
    const fake = FakeRecognizer.instances[0]!;
    fake.end();
    recognizer.stop();
    vi.advanceTimersByTime(1000);
    expect(fake.starts).toBe(1);
  });

  it("gives up with a clear message when the microphone is blocked", () => {
    const { recognizer, failures, last } = make();
    recognizer.start();
    FakeRecognizer.instances[0]!.fail("not-allowed");
    expect(failures).toEqual(["Microphone access was blocked. Allow it in the address bar and try again."]);
    expect(last().listening).toBe(false);
  });

  it("ignores a moment of silence", () => {
    const { recognizer, failures } = make();
    recognizer.start();
    FakeRecognizer.instances[0]!.fail("no-speech");
    expect(failures).toEqual([]);
  });

  it("stops after repeated dropouts instead of restarting forever", () => {
    vi.useFakeTimers();
    const { recognizer, failures, last } = make();
    recognizer.start();
    const fake = FakeRecognizer.instances[0]!;

    for (let i = 0; i < 2; i++) {
      fake.fail("network");
      fake.end();
      vi.advanceTimersByTime(200);
    }
    expect(fake.starts).toBe(3);
    expect(failures).toEqual([]);

    fake.fail("network");
    fake.end();
    vi.advanceTimersByTime(200);
    expect(fake.starts).toBe(3);
    expect(failures).toEqual(["Speech recognition kept dropping out. You can type your explanation instead."]);
    expect(last().listening).toBe(false);
  });

  it("explains when the browser has no recognizer", () => {
    const { recognizer, failures, last } = make({ ctor: null });
    recognizer.start();
    expect(failures).toEqual(["This browser has no built-in speech recognition. Try typing instead."]);
    expect(last()).toBeUndefined();
  });
});
