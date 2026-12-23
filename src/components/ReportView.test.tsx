// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { analyzeExplanation } from "@/lib/analyze";
import { MockChatModel } from "@/lib/mock-model";
import { SAMPLE_TRANSCRIPT, SEED_TOPICS } from "@/lib/seed-topics";
import type { AnalysisResult } from "@/lib/types";
import { ReportView } from "./ReportView";

// The report is tested against real pipeline output: the mock grader's
// analysis of the sample explanation, run through the same verification the
// app performs, so the quotes and line numbers here are the genuine article.
let result: AnalysisResult;

beforeAll(async () => {
  result = await analyzeExplanation(
    { topicTitle: "Photosynthesis", transcript: SAMPLE_TRANSCRIPT, notes: SEED_TOPICS[0]!.notes },
    new MockChatModel(),
  );
});

afterEach(cleanup);

const renderReport = (over: Partial<Parameters<typeof ReportView>[0]> = {}) =>
  render(<ReportView result={result} disagreements={[]} {...over} />);

const card = (name: string) => screen.getByRole("heading", { name, level: 3 }).closest("article") as HTMLElement;

describe("ReportView", () => {
  it("counts the report by kind on its first line, instead of one number 'to review'", () => {
    renderReport();
    // One contradiction, one line partly there, two not mentioned, four covered.
    expect(screen.getByText(/conflicts with your notes/)).toHaveTextContent(
      "1 conflicts with your notes · 1 partly there · 2 not mentioned · 4 ideas covered",
    );
    expect(screen.queryByText(/to review/)).toBeNull();
  });

  it("shows the flags first, most urgent kind first", () => {
    renderReport();
    const chips = screen
      .getAllByRole("article")
      .map((article) => article.querySelector("span")?.textContent?.trim());
    expect(chips.slice(0, 4)).toEqual(["Contradicts your notes", "Partly there", "Not mentioned", "Not mentioned"]);
    // the two "not mentioned" ideas keep the order the grader gave them
    expect(screen.getAllByText("Not mentioned")).toHaveLength(2);
    expect(screen.getByText("Where photosynthesis happens")).toBeInTheDocument();
  });

  it("pairs what the student said with the line of notes that contradicts it", () => {
    renderReport();
    const contradicts = card("Where photosynthesis happens");
    expect(within(contradicts).getByText("You said")).toBeInTheDocument();
    expect(within(contradicts).getByText("Your notes say")).toBeInTheDocument();

    const marks = within(contradicts).getAllByRole("mark").map((mark) => mark.textContent);
    expect(marks).toEqual(["mitochondria", "chloroplasts"]);
    expect(contradicts).toHaveTextContent("I'm pretty sure all of this happens inside the");
    expect(contradicts).toHaveTextContent("Occurs in the");
    expect(within(contradicts).getByRole("button", { name: "line 7" })).toBeInTheDocument();
    expect(within(contradicts).getByRole("button", { name: "line 2" })).toBeInTheDocument();
    expect(contradicts).toHaveTextContent("Try again: Which organelle carries out photosynthesis");
  });

  it("says plainly when an idea was never mentioned, quoting only the notes", () => {
    renderReport();
    const missing = card("The Calvin cycle");
    expect(within(missing).getByText("You didn't mention this.")).toBeInTheDocument();
    expect(within(missing).queryByRole("mark")).toBeNull(); // the whole line is the quote
    expect(missing).toHaveTextContent("The Calvin cycle takes place in the stroma");
    expect(within(missing).getByRole("button", { name: "line 6" })).toBeInTheDocument();
    expect(missing).toHaveTextContent("Whole line quoted.");
  });

  it("shows a partly addressed line as what was said beside what the notes add", () => {
    renderReport();
    const partial = card("The light-dependent reactions");
    expect(partial).toHaveTextContent("oxygen is given off");
    expect(partial).toHaveTextContent("Light-dependent reactions");
    expect(within(partial).getAllByRole("mark")).toHaveLength(2);
    expect(partial).toHaveTextContent("You addressed this but left something out.");
  });

  it("keeps the covered ideas collapsed when there are flags, open when there are none", () => {
    const { rerender } = renderReport();
    const group = screen.getByText("4 ideas you've got down").closest("details")!;
    expect(group).not.toHaveAttribute("open");

    rerender(<ReportView result={{ ...result, verdicts: result.verdicts.filter((v) => v.kind === "covered") }} disagreements={[]} />);
    expect(screen.getByText(/Nothing to review/)).toBeInTheDocument();
    expect(screen.getByText("4 ideas you've got down").closest("details")).toHaveAttribute("open");
  });

  it("says how many points were discarded, and why", () => {
    renderReport({
      result: {
        ...result,
        dropped: [
          { concept: "A", originalKind: "contradicts", reason: "both_quotes_failed" },
          { concept: "B", originalKind: "missing", reason: "note_quote_failed" },
        ],
      },
    });
    expect(screen.getByText(/2 suggested points were discarded/)).toHaveTextContent(/line references could not be tied to a real line/);
  });

  it("jumps to the cited line when a line number is clicked", () => {
    renderReport();
    expect(document.getElementById("qp-lines-n")).not.toHaveAttribute("open");

    fireEvent.click(within(card("Where photosynthesis happens")).getByRole("button", { name: "line 2" }));

    expect(document.getElementById("qp-lines-n")).toHaveAttribute("open");
    expect(document.getElementById("qp-lines-t")).not.toHaveAttribute("open");
    const line = document.getElementById("qp-line-n-1")!;
    expect(line).toHaveTextContent("Occurs in the chloroplasts, mainly in the mesophyll cells of the leaf");
    expect(line.className).toContain("bg-note-soft");
    expect(document.getElementById("qp-line-n-0")!.className).not.toContain("bg-note-soft");
  });

  it("reports a disputed verdict through its key and reflects the saved state", () => {
    const onToggleDisagreement = vi.fn();
    const { rerender } = render(<ReportView result={result} disagreements={[]} onToggleDisagreement={onToggleDisagreement} />);

    fireEvent.click(within(card("Where photosynthesis happens")).getByRole("button", { name: "I disagree with this" }));
    expect(onToggleDisagreement).toHaveBeenCalledWith("contradicts:Where photosynthesis happens");

    rerender(
      <ReportView
        result={result}
        disagreements={["contradicts:Where photosynthesis happens"]}
        onToggleDisagreement={onToggleDisagreement}
      />,
    );
    expect(within(card("Where photosynthesis happens")).getByRole("button", { name: "Marked as disputed" })).toHaveAttribute("aria-pressed", "true");
    // eight cards in all (four flags and four covered): one disputed, seven not
    expect(screen.getAllByRole("button", { name: "I disagree with this" })).toHaveLength(7);
  });

  it("offers no dispute button when the parent passes no handler", () => {
    renderReport();
    expect(screen.queryByRole("button", { name: "I disagree with this" })).not.toBeInTheDocument();
  });
});
