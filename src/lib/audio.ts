/**
 * Pure audio maths for the voice path. 16 kHz 16-bit mono is the format the
 * speech service expects, so recordings are resampled to it, cut on pauses
 * into clips the service accepts, and wrapped as WAV. No browser APIs here.
 */

/** Sample rate every clip is sent at. */
export const TARGET_SAMPLE_RATE = 16_000;

/** Longest recording the app accepts, in milliseconds. */
export const MAX_RECORDING_MS = 180_000;

/** Clips are kept a little under glm-asr's 30-second ceiling. */
export const DEFAULT_MAX_CLIP_SECONDS = 25;

export function floatToPcm16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]!));
    out[i] = sample < 0 ? Math.round(sample * 32768) : Math.round(sample * 32767);
  }
  return out;
}

/** A 44-byte-header PCM WAV file. */
export function encodeWav(pcm: Int16Array, sampleRate: number): ArrayBuffer {
  const dataSize = pcm.byteLength;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeText = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };

  writeText(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true); // PCM block size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // bytes per second
  view.setUint16(32, 2, true); // bytes per sample
  view.setUint16(34, 16, true); // bits per sample
  writeText(36, "data");
  view.setUint32(40, dataSize, true);
  for (let i = 0; i < pcm.length; i++) view.setInt16(44 + i * 2, pcm[i]!, true);
  return buffer;
}

export interface SilenceOptions {
  /** Frame length for energy measurement. Default 20 ms. */
  frameMs?: number;
  /** A pause must last at least this long to be a cut candidate. Default 300 ms. */
  silenceMs?: number;
}

export interface Clip {
  /** First sample of the clip. */
  start: number;
  /** One past the last sample of the clip. */
  end: number;
}

/** Loudness of each frame, from 0 (silence) to 1 (full scale). */
export function frameEnergies(pcm: Int16Array, sampleRate: number, frameMs = 20): Float32Array {
  const frame = Math.max(1, Math.round((sampleRate * frameMs) / 1000));
  const count = Math.ceil(pcm.length / frame);
  const energies = new Float32Array(count);
  for (let f = 0; f < count; f++) {
    let sum = 0;
    const from = f * frame;
    const to = Math.min(pcm.length, from + frame);
    for (let i = from; i < to; i++) {
      const sample = pcm[i]! / 32768;
      sum += sample * sample;
    }
    energies[f] = to > from ? Math.sqrt(sum / (to - from)) : 0;
  }
  return energies;
}

function percentile(values: Float32Array, fraction: number): number {
  if (values.length === 0) return 0;
  const sorted = Array.from(values).sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * fraction)));
  return sorted[index]!;
}

/**
 * Sample positions at which to cut: the middle of every pause. A pause is a
 * run of quiet frames at least `silenceMs` long.
 *
 * "Quiet" is judged against the recording itself. The noise floor is the
 * quietest 15% of frames, but a fluent speaker may pause for less than 15% of
 * the recording, which would put that estimate on speech. So the threshold is
 * also capped well below the typical (median) frame, and a small absolute
 * floor keeps digital silence quiet.
 */
export function pausePoints(pcm: Int16Array, sampleRate: number, opts: SilenceOptions = {}): number[] {
  const frameMs = opts.frameMs ?? 20;
  const energies = frameEnergies(pcm, sampleRate, frameMs);
  if (energies.length === 0) return [];

  const noiseFloor = percentile(energies, 0.15);
  const typical = percentile(energies, 0.5);
  const threshold = Math.max(0.0035, Math.min(noiseFloor * 3, typical * 0.35));
  const minFrames = Math.max(1, Math.round((opts.silenceMs ?? 300) / frameMs));
  const frame = Math.max(1, Math.round((sampleRate * frameMs) / 1000));

  const points: number[] = [];
  let runStart = -1;
  for (let f = 0; f <= energies.length; f++) {
    const quiet = f < energies.length && energies[f]! <= threshold;
    if (quiet) {
      if (runStart === -1) runStart = f;
    } else if (runStart !== -1) {
      if (f - runStart >= minFrames) points.push(Math.round(((runStart + f) / 2) * frame));
      runStart = -1;
    }
  }
  return points;
}

export interface SplitOptions extends SilenceOptions {
  /** Longest clip, in seconds. */
  maxSeconds?: number;
  /** A cut is never placed before this many seconds into a clip. Default 8. */
  minSeconds?: number;
}

/**
 * Cut a recording into clips no longer than `maxSeconds`, cutting at the
 * latest pause inside each clip, or hard-cutting if there is no pause.
 * The clips tile the recording exactly: nothing is dropped or repeated.
 */
export function splitOnSilence(pcm: Int16Array, sampleRate: number, opts: SplitOptions = {}): Clip[] {
  const max = Math.round((opts.maxSeconds ?? DEFAULT_MAX_CLIP_SECONDS) * sampleRate);
  const min = Math.round((opts.minSeconds ?? 8) * sampleRate);
  const pauses = pausePoints(pcm, sampleRate, opts);
  const clips: Clip[] = [];
  let start = 0;

  while (pcm.length - start > max) {
    const limit = start + max;
    let cut = -1;
    for (const point of pauses) {
      if (point > start + min && point <= limit) cut = point;
      if (point > limit) break;
    }
    if (cut === -1) cut = limit;
    clips.push({ start, end: cut });
    start = cut;
  }
  if (pcm.length - start > 0) clips.push({ start, end: pcm.length });
  return clips;
}

export const secondsOf = (samples: number, sampleRate: number): number => samples / sampleRate;
