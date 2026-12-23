import { encodeWav, floatToPcm16, splitOnSilence, TARGET_SAMPLE_RATE, MAX_RECORDING_MS } from "./audio";

/**
 * Microphone recording and the trip from a browser recording to the clips the
 * speech service takes: decode, mix to mono, resample to 16 kHz, cut on
 * pauses, wrap each clip as WAV. Browser APIs only; the maths is in audio.ts.
 */

/** Longest clip sent when the speech service states no limit (keeps requests small). */
export const FALLBACK_MAX_CLIP_SECONDS = 60;

const RECORD_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

export function pickRecordingMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  return RECORD_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
}

export interface Recording {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  /** True when the recording stopped because it reached the maximum length. */
  autoStopped: boolean;
}

export class MicRecorder {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private audio: AudioContext | null = null;
  private chunks: BlobPart[] = [];
  private startedAt = 0;
  private levelTimer: ReturnType<typeof setInterval> | null = null;
  private autoStopTimer: ReturnType<typeof setTimeout> | null = null;
  private autoStopped = false;
  private settle: { resolve: (recording: Recording) => void; reject: (error: Error) => void } | null = null;

  constructor(
    private readonly onLevel: (level: number) => void,
    private readonly onTick: (elapsedMs: number) => void,
    /** Called when the recording reaches the maximum length. It should call `stop()`. */
    private readonly onAutoStop: (() => void) | null = null,
  ) {}

  get recording(): boolean {
    return this.recorder !== null;
  }

  async start(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    const mimeType = pickRecordingMimeType();
    const recorder = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
    this.recorder = recorder;
    this.chunks = [];
    this.autoStopped = false;
    this.startedAt = performance.now();

    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) this.chunks.push(event.data);
    };
    recorder.onstop = () => {
      const recording: Recording = {
        blob: new Blob(this.chunks, { type: recorder.mimeType || mimeType || "audio/webm" }),
        mimeType: recorder.mimeType || mimeType || "audio/webm",
        durationMs: Math.round(performance.now() - this.startedAt),
        autoStopped: this.autoStopped,
      };
      this.release();
      this.settle?.resolve(recording);
    };
    recorder.onerror = () => {
      const message = "The microphone stopped unexpectedly.";
      this.release();
      this.settle?.reject(new Error(message));
    };

    // Data is collected four times a second, so little is lost if the tab dies.
    recorder.start(250);
    this.meterLevel();
    this.autoStopTimer = setTimeout(() => {
      this.autoStopped = true;
      // The owner stops the recorder itself when it handles the auto-stop.
      if (this.onAutoStop) this.onAutoStop();
      else this.stop().catch(() => undefined);
    }, MAX_RECORDING_MS);
  }

  /** Stops the microphone and resolves with the recording. */
  stop(): Promise<Recording> {
    const recorder = this.recorder;
    if (!recorder || recorder.state === "inactive") {
      return Promise.reject(new Error("The microphone is not recording."));
    }
    return new Promise<Recording>((resolve, reject) => {
      this.settle = { resolve, reject };
      recorder.stop();
    });
  }

  /** A simple loudness meter so the speaker can see they are being heard. */
  private meterLevel(): void {
    try {
      this.audio = new AudioContext();
      const source = this.audio.createMediaStreamSource(this.stream!);
      const analyser = this.audio.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const buffer = new Uint8Array(analyser.fftSize);
      this.levelTimer = setInterval(() => {
        analyser.getByteTimeDomainData(buffer);
        let sum = 0;
        for (const value of buffer) {
          const sample = (value - 128) / 128;
          sum += sample * sample;
        }
        const elapsed = performance.now() - this.startedAt;
        this.onLevel(Math.min(1, Math.sqrt(sum / buffer.length) * 4));
        this.onTick(elapsed);
      }, 100);
    } catch {
      // The meter is a nicety; recording works without it.
    }
  }

  private release(): void {
    if (this.levelTimer !== null) clearInterval(this.levelTimer);
    if (this.autoStopTimer !== null) clearTimeout(this.autoStopTimer);
    this.levelTimer = null;
    this.autoStopTimer = null;
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = null;
    this.recorder = null;
    void this.audio?.close().catch(() => undefined);
    this.audio = null;
  }
}

/** Decodes a recording to 16 kHz mono PCM. */
export async function blobToPcm(blob: Blob, targetRate = TARGET_SAMPLE_RATE): Promise<Int16Array> {
  const context = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await context.decodeAudioData(await blob.arrayBuffer());
  } finally {
    void context.close().catch(() => undefined);
  }
  // Playing the buffer inside an OfflineAudioContext at another sample rate
  // resamples it, and a single output channel mixes stereo down.
  const frames = Math.max(1, Math.ceil(decoded.duration * targetRate));
  const offline = new OfflineAudioContext(1, frames, targetRate);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start(0);
  const rendered = await offline.startRendering();
  return floatToPcm16(rendered.getChannelData(0));
}

/** Turns a recording into WAV clips the speech service accepts. */
export async function recordingToClips(
  blob: Blob,
  maxClipSeconds: number | null,
): Promise<{ clips: Blob[]; durationSeconds: number }> {
  const pcm = await blobToPcm(blob);
  const limit = maxClipSeconds ?? FALLBACK_MAX_CLIP_SECONDS;
  const parts = splitOnSilence(pcm, TARGET_SAMPLE_RATE, { maxSeconds: limit });
  return {
    clips: parts.map(
      (part) => new Blob([encodeWav(pcm.subarray(part.start, part.end), TARGET_SAMPLE_RATE)], { type: "audio/wav" }),
    ),
    durationSeconds: pcm.length / TARGET_SAMPLE_RATE,
  };
}
