import { describe, expect, it, vi } from "vitest";
import { AnalysisError, analyzeExplanation } from "./analyze";
import { LIMITS } from "./limits";
import { MockChatModel } from "./mock-model";
import { SAMPLE_TRANSCRIPT, SEED_TOPICS } from "./seed-topics";
import type { ChatMessage, ChatModel, ChatTurn } from "./types";
import { matchTier } from "./verdicts";

const NOTES = SEED_TOPICS[0]!.notes;

/** A model whose replies are scripted, one per call. Records every request. */
class Scripted implements ChatModel {
  readonly name = "scripted";
  calls = 0;
  readonly requests: ChatMessage[][] = [];
  readonly budgets: (number | undefined)[] = [];
  constructor(private readonly replies: string[]) {}

  async complete(messages: ChatMessage[], opts?: { json?: boolean; maxTokens?: number }): Promise<ChatTurn> {
    this.calls += 1;
    this.requests.push(messages);
    this.budgets.push(opts?.maxTokens);
    const reply = this.replies[this.calls - 1];
    if (reply === undefined) throw new Error(`no reply scripted for call ${this.calls}`);
    return { text: reply, promptTokens: 100, completionTokens: 50 };
  }
}

const MITOCHONDRIA_LINE = 7; // 1-based line of "… inside the mitochondria." in the sample

const reply = (verdicts: unknown[], summary = "Solid overall.") =>
  JSON.stringify({ verdicts, summary });

const contradiction = (over: object = {}) => ({
  kind: "contradicts",
  concept: "Where photosynthesis happens",
  t: MITOCHONDRIA_LINE,
  tHighlight: "mitochondria",
  n: 2,
  nHighlight: "chloroplasts",
  explanation: "You placed photosynthesis in the mitochondria; your notes say chloroplasts.",
  drillPrompt: "Which organelle carries out photosynthesis?",
  ...over,
});

const input = { topicTitle: "Photosynthesis", transcript: SAMPLE_TRANSCRIPT, notes: NOTES };

describe("analyzeExplanation — the happy path", () => {
  it("returns verdicts whose quotes are taken from the student's own lines", async () => {
    const result = await analyzeExplanation(input, new MockChatModel());

    const contradictionVerdict = result.verdicts.find((v) => v.kind === "contradicts");
    expect(contradictionVerdict).toBeDefined();
    expect(contradictionVerdict!.transcriptQuote).toMatchObject({
      text: "mitochondria",
      unit: MITOCHONDRIA_LINE - 1,
      scope: "phrase",
      tier: "exact",
    });
    expect(contradictionVerdict!.transcriptQuote!.context).toBe(
      "I'm pretty sure all of this happens inside the mitochondria.",
    );
    expect(contradictionVerdict!.noteQuote).toMatchObject({
      text: "chloroplasts",
      unit: 1,
      scope: "phrase",
    });

    const missing = result.verdicts.filter((v) => v.kind === "missing");
    expect(missing.map((v) => v.concept).sort()).toEqual(["The Calvin cycle", "What limits the rate"]);
    for (const v of missing) {
      expect(v.transcriptQuote).toBeNull();
      expect(v.noteQuote?.scope).toBe("unit");
      expect(result.units.n[v.noteQuote!.unit!]).toBe(v.noteQuote!.context);
    }

    // A notes line the student partly addressed is "partial", once, with both sides quoted.
    const partial = result.verdicts.find((v) => v.kind === "partial");
    expect(partial).toMatchObject({
      concept: "The light-dependent reactions",
      transcriptQuote: { text: "oxygen is given off", unit: 5 },
      noteQuote: { text: "Light-dependent reactions", unit: 4 },
    });

    expect(result.meta).toMatchObject({ model: "mock", calls: 1, repair: "none", invalidItems: 0 });
    expect(result.dropped).toEqual([]);
    expect(result.summary).toContain("Review");
  });

  it("every quote it returns is text that exists in the numbered lines", async () => {
    const result = await analyzeExplanation(input, new MockChatModel());
    expect(result.verdicts.length).toBeGreaterThan(5);
    for (const v of result.verdicts) {
      for (const q of [v.transcriptQuote, v.noteQuote]) {
        if (!q) continue;
        const source = q === v.transcriptQuote ? result.units.t : result.units.n;
        expect(matchTier(q.text, source[q.unit!]!)).not.toBeNull();
        expect(source[q.unit!]).toBe(q.context);
      }
    }
  });

  it("numbers the lines for the model and states the rules once", async () => {
    const mock = new MockChatModel();
    const spy = { requests: [] as ChatMessage[][] };
    const recording: ChatModel = {
      name: "recording",
      complete: async (messages) => {
        spy.requests.push(messages);
        return mock.complete(messages);
      },
    };
    const result = await analyzeExplanation(input, recording);
    const [system, user] = spy.requests[0]!;
    expect(system!.role).toBe("system");
    expect(system!.content).toContain("YOU DO NOT WRITE QUOTES");
    expect(user!.content).toContain(`[t${MITOCHONDRIA_LINE}] I'm pretty sure all of this happens inside the mitochondria.`);
    expect(user!.content).toContain(`[n${result.units.n.length}] Respiration, which releases energy from glucose, takes place in the mitochondria`);
    expect(user!.content).toContain("TOPIC: Photosynthesis");
  });
});

describe("analyzeExplanation — repairs", () => {
  it("reads JSON wrapped in prose or a code fence without a repair call", async () => {
    const model = new Scripted(["Here you go:\n```json\n" + reply([contradiction()]) + "\n```"]);
    const result = await analyzeExplanation(input, model);
    expect(model.calls).toBe(1);
    expect(result.meta.repair).toBe("none");
    expect(result.verdicts).toHaveLength(1);
  });

  it("asks once for a readable reply when the first is not JSON", async () => {
    const model = new Scripted(["Sorry, I cannot help with that.", reply([contradiction()])]);
    const result = await analyzeExplanation(input, model);
    expect(result.meta).toMatchObject({ calls: 2, repair: "format" });
    const repair = model.requests[1]!;
    expect(repair.at(-1)!.role).toBe("user");
    expect(repair.at(-2)).toMatchObject({ role: "assistant", content: "Sorry, I cannot help with that." });
    expect(result.verdicts[0]!.kind).toBe("contradicts");
  });

  it("gives up when two replies are unreadable", async () => {
    const model = new Scripted(["nope", "still nope"]);
    await expect(analyzeExplanation(input, model)).rejects.toMatchObject({ name: "AnalysisError", code: "bad_output" });
    expect(model.calls).toBe(2);
  });

  it("never makes a third call", async () => {
    const model = new Scripted(["nope", "still nope", reply([contradiction()])]);
    await expect(analyzeExplanation(input, model)).rejects.toBeInstanceOf(AnalysisError);
    expect(model.calls).toBe(2);
  });

  it("asks for real line numbers when a verdict cites one that does not exist", async () => {
    const broken = contradiction({ t: 999, tHighlight: "mitochondria" });
    const fixed = contradiction();
    const model = new Scripted([reply([broken, { ...fixed, concept: "Role of chlorophyll", kind: "covered", t: 3, tHighlight: "chlorophyll", n: 3, nHighlight: "Chlorophyll" }]), reply([fixed])]);
    const result = await analyzeExplanation(input, model);

    expect(result.meta.repair).toBe("citations");
    const repair = model.requests[1]!.at(-1)!.content;
    expect(repair).toContain("(contradicts) Where photosynthesis happens");
    expect(repair).not.toContain("Role of chlorophyll");

    expect(result.verdicts.map((v) => v.concept).sort()).toEqual(["Role of chlorophyll", "Where photosynthesis happens"]);
    const fixedVerdict = result.verdicts.find((v) => v.concept === "Where photosynthesis happens")!;
    expect(fixedVerdict.transcriptQuote?.unit).toBe(MITOCHONDRIA_LINE - 1);
  });

  it("reports verdicts the repair could not save as dropped, keeping the good ones", async () => {
    const good = { kind: "covered", concept: "Role of chlorophyll", t: 3, tHighlight: "chlorophyll", n: 3, nHighlight: "Chlorophyll", explanation: "Right." };
    const model = new Scripted([reply([contradiction({ t: 999 }), good]), reply([])]);
    const result = await analyzeExplanation(input, model);
    expect(result.verdicts.map((v) => v.concept)).toEqual(["Role of chlorophyll"]);
    expect(result.dropped).toEqual([
      { concept: "Where photosynthesis happens", originalKind: "contradicts", reason: "transcript_quote_failed" },
    ]);
  });

  it("drops a contradiction whose note line does not exist instead of relabelling it", async () => {
    const good = { kind: "covered", concept: "Role of chlorophyll", t: 3, tHighlight: "chlorophyll", n: 3, nHighlight: "Chlorophyll", explanation: "Right." };
    const model = new Scripted([reply([contradiction({ n: 999 }), good]), reply([])]);
    const result = await analyzeExplanation(input, model);
    expect(result.meta.repair).toBe("citations");
    expect(result.verdicts.map((v) => v.concept)).toEqual(["Role of chlorophyll"]);
    expect(result.dropped).toEqual([
      { concept: "Where photosynthesis happens", originalKind: "contradicts", reason: "note_quote_failed" },
    ]);
  });

  it("fails honestly when nothing can be tied to a real line", async () => {
    const model = new Scripted([reply([contradiction({ t: 999 })]), reply([contradiction({ t: 998 })])]);
    await expect(analyzeExplanation(input, model)).rejects.toMatchObject({ code: "empty_output" });
  });

  it("spends the single repair on an unreadable reply, not on line numbers", async () => {
    const model = new Scripted(["not json", reply([contradiction({ t: 999 })])]);
    await expect(analyzeExplanation(input, model)).rejects.toMatchObject({ code: "empty_output" });
    expect(model.calls).toBe(2);
  });
});

describe("analyzeExplanation — robustness", () => {
  it("drops a `covered` that shares both lines with a `contradicts`", async () => {
    const model = new Scripted([reply([contradiction(), contradiction({ kind: "covered", concept: "Photosynthesis location is fine" })])]);
    const result = await analyzeExplanation(input, model);
    expect(result.verdicts.map((v) => v.kind)).toEqual(["contradicts"]);
    expect(result.dropped).toEqual([{ concept: "Photosynthesis location is fine", originalKind: "covered", reason: "superseded_by_flag" }]);
  });

  it("counts replies that are not shaped like a verdict and keeps the rest", async () => {
    const model = new Scripted([reply([contradiction(), { kind: "brilliant", concept: "x" }, "garbage"])]);
    const result = await analyzeExplanation(input, model);
    expect(result.meta.invalidItems).toBe(2);
    expect(result.verdicts).toHaveLength(1);
  });

  it("rejects input that is too short or too long", async () => {
    const model = new MockChatModel();
    await expect(analyzeExplanation({ ...input, transcript: "too short" }, model)).rejects.toMatchObject({ code: "invalid_input" });
    await expect(analyzeExplanation({ ...input, notes: "x".repeat(60_001) }, model)).rejects.toMatchObject({ code: "invalid_input" });
    await expect(analyzeExplanation({ ...input, notes: " \n " }, model)).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("refuses notes too long for one check to grade, before calling the model", async () => {
    const lines = (count: number) => Array.from({ length: count }, (_, i) => `- Fact number ${i + 1} about the topic.`).join("\n");
    const model = new MockChatModel();
    const call = vi.spyOn(model, "complete");

    await expect(analyzeExplanation({ ...input, notes: lines(LIMITS.notesMaxLines + 1) }, model)).rejects.toMatchObject({
      name: "AnalysisError",
      code: "invalid_input",
      message: expect.stringContaining(`one check covers ${LIMITS.notesMaxLines}`),
    });
    expect(call).not.toHaveBeenCalled();

    // Exactly at the limit is fine, and the reply budget grows with the number of lines.
    const atLimit = new Scripted([reply([contradiction()])]);
    await analyzeExplanation({ ...input, notes: lines(LIMITS.notesMaxLines) }, atLimit);
    expect(atLimit.budgets[0]).toBe(6000);
  });

  it("gives the model room for one verdict per line, and no blank cheque", async () => {
    // The sample has 7 transcript lines and 9 notes lines: 1500 tokens plus 130 for each.
    const model = new Scripted([reply([contradiction()])]);
    await analyzeExplanation(input, model);
    expect(model.budgets[0]).toBe(1500 + 130 * 16);
  });

  it("works when the transcript has no punctuation at all", async () => {
    const transcript = SAMPLE_TRANSCRIPT.replace(/[.,']/g, "");
    const result = await analyzeExplanation({ ...input, transcript }, new MockChatModel());
    expect(result.verdicts.some((v) => v.kind === "contradicts")).toBe(true);
    expect(result.units.t.length).toBeGreaterThan(1);
  });
});
