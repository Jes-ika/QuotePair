import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnalysisResult, Session, Topic } from "./types";
import { buildExport, copyText, exportFileName } from "./export";

afterEach(() => vi.unstubAllGlobals());

const topic: Topic = { id: "seed-bigO", title: "Big-O notation: growth & bounds", notes: "- Big-O is an upper bound", createdAt: 0, updatedAt: 0 };

const analysis: AnalysisResult = {
  verdicts: [],
  dropped: [],
  summary: "",
  units: { t: [], n: [] },
  meta: { model: "glm-5.3-flash", calls: 1, repair: "none", invalidItems: 0, promptTokens: 1, completionTokens: 1, durationMs: 1 },
};

const session: Session = {
  id: "abc",
  topicId: topic.id,
  // A local time, so the file name reads the same wherever the test runs.
  createdAt: new Date(2026, 11, 24, 1, 36).getTime(),
  inputMode: "voice",
  sttProvider: "browser",
  transcriptOriginal: "what was heard",
  transcript: "what was corrected",
  analysis,
  disagreements: ["contradicts:bounds"],
  audio: new Blob(["bytes of sound"]),
};

describe("export", () => {
  it("holds what was said, both versions, the notes, the report and the disputes, but not the audio", () => {
    const file = buildExport(session, topic, new Date(Date.UTC(2026, 11, 24, 18, 0)));
    expect(file).toMatchObject({
      format: 1,
      exportedAt: "2026-12-24T18:00:00.000Z",
      topic: { title: topic.title, notes: topic.notes },
      session: {
        inputMode: "voice",
        sttProvider: "browser",
        transcriptOriginal: "what was heard",
        transcript: "what was corrected",
        disagreements: ["contradicts:bounds"],
      },
    });
    expect(JSON.stringify(file)).not.toContain("bytes of sound");
    expect(file.session.analysis).toBe(analysis);
  });

  it("names the file after the topic and the time of the check, with a safe slug", () => {
    expect(exportFileName(session, topic)).toBe("quotepair-big-o-notation-growth-bounds-20261224-0136.json");
    expect(exportFileName(session, { ...topic, title: "  !!!  " })).toBe("quotepair-topic-20261224-0136.json");
  });
});

describe("copyText", () => {
  it("copies when the browser allows it", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await copyText("some words");
    expect(writeText).toHaveBeenCalledWith("some words");
  });

  it("rejects with a plain reason when the browser refuses, and keeps the browser's wording for the console", async () => {
    // What Chrome says when the page is not the focused document.
    vi.stubGlobal("navigator", {
      clipboard: {
        writeText: async () => {
          throw new DOMException("Failed to execute 'writeText' on 'Clipboard': Document is not focused.", "NotAllowedError");
        },
      },
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(copyText("some words")).rejects.toThrow("This browser didn't allow copying.");
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
