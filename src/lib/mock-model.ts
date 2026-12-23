import type { ChatMessage, ChatModel, ChatTurn } from "./types";
import type { VerdictKind } from "./verdicts";

/**
 * A stand-in grader for development, tests and the keyless demo. It is NOT the
 * product: it only recognises the sample photosynthesis explanation, by
 * keyword. Set QP_LLM_MODEL=mock to use it.
 */

interface Rule {
  kind: VerdictKind;
  concept: string;
  /** Regex the student's line must match (for kinds that need t). */
  said?: RegExp;
  /** Regex the notes line must match (for kinds that need n). */
  noted: RegExp;
  /** Regex that must NOT match the transcript, for "missing". */
  absent?: RegExp;
  tHighlight?: string | null;
  nHighlight?: string | null;
  explanation: string;
  drillPrompt: string | null;
}

const RULES: Rule[] = [
  {
    kind: "contradicts",
    concept: "Where photosynthesis happens",
    said: /mitochondria/i,
    noted: /Occurs in the chloroplasts/i,
    tHighlight: "mitochondria",
    nHighlight: "chloroplasts",
    explanation:
      "You placed photosynthesis in the mitochondria. Your notes put it in the chloroplasts; respiration is what happens in the mitochondria.",
    drillPrompt: "Which organelle carries out photosynthesis, and what happens in the mitochondria?",
  },
  {
    kind: "covered",
    concept: "What chlorophyll does",
    said: /chlorophyll/i,
    noted: /Chlorophyll absorbs light energy/i,
    explanation: "You said chlorophyll captures light energy, which is what your notes say.",
    drillPrompt: "Which wavelengths does chlorophyll absorb, and which does it reflect?",
  },
  {
    kind: "covered",
    concept: "Why leaves look green",
    said: /reflects the green light/i,
    noted: /green light is reflected/i,
    explanation: "You said green light is reflected, which is why leaves look green.",
    drillPrompt: null,
  },
  {
    kind: "covered",
    concept: "Inputs and outputs",
    said: /carbon dioxide/i,
    noted: /Overall reaction/i,
    explanation: "You named carbon dioxide and water going in, and glucose coming out.",
    drillPrompt: null,
  },
  {
    kind: "covered",
    concept: "Oxygen is released",
    said: /oxygen/i,
    noted: /releasing O2/i,
    explanation: "You said oxygen is given off as a by-product, as your notes do.",
    drillPrompt: null,
  },
  {
    kind: "covered",
    concept: "Starch and respiration",
    said: /starch/i,
    noted: /Glucose is stored as starch/i,
    explanation: "You said glucose is stored as starch and that respiration releases its energy.",
    drillPrompt: null,
  },
  {
    kind: "missing",
    concept: "The light-dependent reactions",
    noted: /Light-dependent reactions/i,
    absent: /thylakoid|light-dependent|NADPH/i,
    explanation:
      "Your notes describe the light-dependent reactions in the thylakoid membranes, which make ATP and NADPH and split water. You didn't mention this stage.",
    drillPrompt: "What happens during the light-dependent reactions, and where?",
  },
  {
    kind: "missing",
    concept: "The Calvin cycle",
    noted: /Calvin cycle/i,
    absent: /Calvin|stroma/i,
    explanation:
      "Your notes place the Calvin cycle in the stroma, where ATP and NADPH are used to fix CO2 into glucose. You didn't mention it.",
    drillPrompt: "Where does the Calvin cycle happen and what does it use to build glucose?",
  },
  {
    kind: "missing",
    concept: "What limits the rate",
    noted: /limited by light intensity/i,
    absent: /limit/i,
    explanation: "Your notes list light intensity, CO2 concentration and temperature as the factors that limit the rate. You didn't cover this.",
    drillPrompt: "Which three factors limit the rate of photosynthesis?",
  },
];

/** Reads the numbered lines of one section of the grading request. */
function readUnits(content: string, tag: "t" | "n"): string[] {
  const pattern = new RegExp(`^\\[${tag}(\\d+)\\] (.*)$`, "gm");
  const units: string[] = [];
  for (const match of content.matchAll(pattern)) {
    units[Number(match[1]) - 1] = match[2] ?? "";
  }
  return units;
}

function findIndex(units: string[], pattern: RegExp): number | null {
  const index = units.findIndex((text) => pattern.test(text));
  return index === -1 ? null : index;
}

/** The mock's verdicts for one transcript and one set of notes, as model output. */
export function mockGrade(transcript: string[], notes: string[]): Record<string, unknown>[] {
  const whole = transcript.join(" ");
  const out: Record<string, unknown>[] = [];
  for (const rule of RULES) {
    const t = rule.said ? findIndex(transcript, rule.said) : null;
    const n = findIndex(notes, rule.noted);
    if (n === null) continue;
    if (rule.said && t === null) continue;
    if (rule.absent?.test(whole)) continue;
    out.push({
      kind: rule.kind,
      concept: rule.concept,
      t: t === null ? null : t + 1,
      tHighlight: rule.tHighlight ?? null,
      n: n + 1,
      nHighlight: rule.nHighlight ?? null,
      explanation: rule.explanation,
      drillPrompt: rule.drillPrompt,
    });
  }
  return out;
}

export class MockChatModel implements ChatModel {
  readonly name = "mock";

  async complete(messages: ChatMessage[]): Promise<ChatTurn> {
    const request = messages.find((message) => message.role === "user" && message.content.startsWith("TOPIC:"));
    if (!request) return { text: '{"verdicts":[]}' };
    const verdicts = mockGrade(readUnits(request.content, "t"), readUnits(request.content, "n"));
    return {
      text: JSON.stringify({
        verdicts,
        summary:
          "You have the overall idea and most of the details right. Review the two stages inside the chloroplast, and where photosynthesis happens.",
      }),
    };
  }
}
