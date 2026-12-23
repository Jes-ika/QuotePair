import { describe, expect, it } from "vitest";
import {
  DEFAULT_MAX_CLIP_SECONDS,
  encodeWav,
  floatToPcm16,
  frameEnergies,
  pausePoints,
  splitOnSilence,
  TARGET_SAMPLE_RATE,
} from "./audio";

const RATE = TARGET_SAMPLE_RATE;

const samplesOf = (ms: number) => Math.round((ms * RATE) / 1000);

function tone(ms: number, amplitude = 0.3): Float32Array {
  const out = new Float32Array(samplesOf(ms));
  for (let i = 0; i < out.length; i++) out[i] = amplitude * Math.sin((2 * Math.PI * 220 * i) / RATE);
  return out;
}

function quiet(ms: number, amplitude = 0): Float32Array {
  const out = new Float32Array(samplesOf(ms));
  if (amplitude > 0) {
    // deterministic noise, so the tests are reproducible
    let seed = 12345;
    for (let i = 0; i < out.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      out[i] = amplitude * ((seed / 0x7fffffff) * 2 - 1);
    }
  }
  return out;
}

const build = (...parts: Float32Array[]): Int16Array => {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const joined = new Float32Array(total);
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }
  return floatToPcm16(joined);
};

const seconds = (samples: number) => samples / RATE;

describe("floatToPcm16", () => {
  it("maps full scale to the extremes and zero to zero", () => {
    const pcm = floatToPcm16(new Float32Array([0, 1, -1, 0.5, -0.5]));
    expect(Array.from(pcm)).toEqual([0, 32767, -32768, 16384, -16384]);
  });

  it("clamps values outside the range", () => {
    expect(Array.from(floatToPcm16(new Float32Array([2, -3])))).toEqual([32767, -32768]);
  });
});

describe("encodeWav", () => {
  const pcm = new Int16Array([0, 1000, -1000]);
  const bytes = new Uint8Array(encodeWav(pcm, RATE));
  const text = (at: number, length: number) =>
    String.fromCharCode(...bytes.slice(at, at + length));

  it("writes the RIFF/WAVE headers and the format chunk", () => {
    expect(text(0, 4)).toBe("RIFF");
    expect(new DataView(bytes.buffer).getUint32(4, true)).toBe(36 + 6);
    expect(text(8, 4)).toBe("WAVE");
    expect(text(12, 4)).toBe("fmt ");
    const view = new DataView(bytes.buffer);
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(RATE);
    expect(view.getUint32(28, true)).toBe(RATE * 2);
    expect(view.getUint16(34, true)).toBe(16);
    expect(text(36, 4)).toBe("data");
    expect(view.getUint32(40, true)).toBe(6);
    expect(bytes).toHaveLength(44 + 6);
  });

  it("stores the samples as little-endian 16-bit values", () => {
    const view = new DataView(bytes.buffer);
    expect([0, 2, 4].map((at) => view.getInt16(44 + at, true))).toEqual([0, 1000, -1000]);
  });
});

describe("frameEnergies", () => {
  it("is 0 for silence and the RMS value for a tone", () => {
    expect(frameEnergies(build(quiet(200)), RATE)[5]).toBe(0);
    const energy = frameEnergies(build(tone(200, 0.5)), RATE)[5]!;
    expect(energy).toBeCloseTo(0.5 / Math.SQRT2, 2);
  });

  it("makes one frame per 20 ms", () => {
    expect(frameEnergies(build(quiet(1000)), RATE)).toHaveLength(50);
  });
});

describe("pausePoints", () => {
  it("finds the middle of each pause between utterances", () => {
    const pcm = build(tone(1000), quiet(500), tone(1000), quiet(500), tone(1000));
    const points = pausePoints(pcm, RATE).map(seconds);
    expect(points).toHaveLength(2);
    expect(points[0]).toBeCloseTo(1.25, 1);
    expect(points[1]).toBeCloseTo(2.75, 1);
  });

  it("ignores pauses shorter than the minimum", () => {
    const pcm = build(tone(1000), quiet(100), tone(1000));
    expect(pausePoints(pcm, RATE)).toEqual([]);
  });

  it("works in a noisy room with a quiet voice", () => {
    const pcm = build(tone(1000, 0.06), quiet(500, 0.01), tone(1000, 0.06));
    expect(pausePoints(pcm, RATE).map(seconds)[0]).toBeCloseTo(1.25, 1);
  });

  it("works in a loud room", () => {
    const pcm = build(tone(1000, 0.6), quiet(500, 0.05), tone(1000, 0.6));
    expect(pausePoints(pcm, RATE).map(seconds)[0]).toBeCloseTo(1.25, 1);
  });

  it("treats digital silence as one long pause", () => {
    expect(pausePoints(build(quiet(2000)), RATE).map(seconds)).toEqual([1]);
    expect(pausePoints(build(quiet(100)), RATE)).toEqual([]);
  });

  it("respects a custom minimum pause", () => {
    const pcm = build(tone(1000), quiet(400), tone(1000));
    expect(pausePoints(pcm, RATE, { silenceMs: 500 })).toEqual([]);
  });
});

describe("splitOnSilence", () => {
  const blocks = (blockMs: number, toneMs: number, count: number) =>
    build(...Array.from({ length: count }, () => [tone(toneMs), quiet(blockMs - toneMs)]).flat());

  it("returns [] for an empty recording", () => {
    expect(splitOnSilence(new Int16Array(0), RATE)).toEqual([]);
  });

  it("keeps a short recording whole", () => {
    const pcm = build(tone(5000));
    expect(splitOnSilence(pcm, RATE)).toEqual([{ start: 0, end: pcm.length }]);
  });

  it("cuts a long recording at pauses, inside each clip's limit", () => {
    // six 10-second blocks: 9.4 s of speech then 0.6 s of pause
    const pcm = blocks(10_000, 9400, 6);
    const clips = splitOnSilence(pcm, RATE).map((clip) => [seconds(clip.start), seconds(clip.end)]);

    expect(clips).toHaveLength(3);
    expect(clips[0]).toEqual([0, 19.7]);
    expect(clips[1]![0]).toBeCloseTo(19.7, 5);
    for (const [start, end] of clips) {
      expect(end - start).toBeLessThanOrEqual(DEFAULT_MAX_CLIP_SECONDS + 1e-9);
    }
  });

  it("tiles the recording exactly, dropping and repeating nothing", () => {
    const pcm = blocks(7000, 6400, 9);
    const clips = splitOnSilence(pcm, RATE);
    expect(clips[0]!.start).toBe(0);
    expect(clips.at(-1)!.end).toBe(pcm.length);
    for (let i = 1; i < clips.length; i++) expect(clips[i]!.start).toBe(clips[i - 1]!.end);
  });

  it("hard-cuts when there is no pause to use", () => {
    const pcm = build(tone(60_000));
    expect(splitOnSilence(pcm, RATE).map((c) => [seconds(c.start), seconds(c.end)])).toEqual([
      [0, 25],
      [25, 50],
      [50, 60],
    ]);
  });

  it("never cuts a clip shorter than the minimum", () => {
    // an early pause at 2.1 s must be skipped in favour of the next usable one
    const pcm = build(tone(1900), quiet(400), tone(17_700), quiet(400), tone(30_000));
    const clips = splitOnSilence(pcm, RATE);
    expect(seconds(clips[0]!.end)).toBeCloseTo(20.2, 1);
  });

  it("honours a different clip limit", () => {
    const pcm = blocks(4000, 3500, 10);
    const clips = splitOnSilence(pcm, RATE, { maxSeconds: 12 });
    for (const clip of clips) expect(seconds(clip.end - clip.start)).toBeLessThanOrEqual(12);
    expect(clips.length).toBeGreaterThanOrEqual(4);
  });
});
