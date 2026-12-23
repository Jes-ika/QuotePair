// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError } from "@/lib/api";
import { TalkCapture } from "./ExplainView";

// A microphone that opens and closes on demand, and a server that fails
// however the test wants it to.
const fake = vi.hoisted(() => {
  class Recorder {
    recording = false;
    async start(): Promise<void> {
      this.recording = true;
    }
    async stop() {
      this.recording = false;
      return { blob: new Blob(["audio"]), mimeType: "audio/webm", durationMs: 1500, autoStopped: false };
    }
  }
  return {
    mic: { MicRecorder: Recorder, recordingToClips: async () => ({ clips: [new Blob(["clip"])], durationSeconds: 1.5 }) },
    server: { failure: null as Error | null },
  };
});

vi.mock("@/lib/mic", () => fake.mic);
vi.mock("@/lib/stt", () => ({
  transcribeClips: async () => {
    if (fake.server.failure) throw fake.server.failure;
    return "some words";
  },
}));

const BROWSER_SPEECH = "Use this browser's speech recognition";

function mount(onUseBrowserSpeech?: () => void) {
  return render(
    <TalkCapture
      voice={{ mode: "server", maxClipSeconds: 25 }}
      notes=""
      onCaptured={vi.fn()}
      onTyping={vi.fn()}
      onUseBrowserSpeech={onUseBrowserSpeech}
    />,
  );
}

async function recordOnce(ui: ReturnType<typeof mount>) {
  fireEvent.click(ui.getByRole("button", { name: "Start recording" }));
  fireEvent.click(await ui.findByRole("button", { name: "Stop recording" }));
}

afterEach(() => {
  cleanup();
  fake.server.failure = null;
});

describe("TalkCapture after the server's speech service fails", () => {
  it("offers this browser's recognizer instead of a hopeless retry when the refusal is final", async () => {
    fake.server.failure = new ApiRequestError("This deployment's key has no speech credit.", "stt_not_paid", 503);
    const onUseBrowserSpeech = vi.fn();
    const ui = mount(onUseBrowserSpeech);

    await recordOnce(ui);
    await ui.findByText("Speech recognition isn't available");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByText("Server code: stt_not_paid")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: BROWSER_SPEECH }));
    expect(onUseBrowserSpeech).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Speech recognition isn't available")).toBeNull();
  });

  it("keeps offering a retry while the failure may pass", async () => {
    fake.server.failure = new ApiRequestError("The speech service is busy right now.", "stt_busy", 503);
    const ui = mount(vi.fn());

    await recordOnce(ui);
    await ui.findByText("The service is busy");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: BROWSER_SPEECH })).toBeNull();
  });

  it("always leaves typing as the way forward", async () => {
    fake.server.failure = new ApiRequestError("x", "stt_key_rejected", 503);
    const ui = mount(); // this browser has no speech recognizer of its own

    await recordOnce(ui);
    await ui.findByText("The key was rejected");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.queryByRole("button", { name: BROWSER_SPEECH })).toBeNull();
    expect(screen.getByRole("button", { name: "Type it instead" })).toBeTruthy();
  });
});
