// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "@/lib/limits";
import { NewTopicView } from "./NewTopicView";

const mocks = vi.hoisted(() => ({ push: vi.fn(), saveTopic: vi.fn(), extractPdfText: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/lib/db", () => ({ newId: () => "topic-1", saveTopic: mocks.saveTopic }));
// The PDF reader itself is tested in src/lib/pdf.test.ts; here only what the form does with its answer.
vi.mock("@/lib/pdf", () => ({ extractPdfText: mocks.extractPdfText }));

const lines = (count: number) =>
  Array.from({ length: count }, (_, i) => `- Fact number ${i + 1} about the topic.`).join("\n");

const SAVE = "Save and start explaining";

function fill(count: number) {
  fireEvent.change(screen.getByLabelText("Topic"), { target: { value: "Lecture 3" } });
  fireEvent.change(screen.getByLabelText("Notes"), { target: { value: lines(count) } });
}

/** Puts a file on the hidden file input, the way choosing one does. */
function choose(file: File) {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  Object.defineProperty(file, "arrayBuffer", { value: async () => new ArrayBuffer(8) });
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  fireEvent.change(input);
}

const pdf = () => new File(["%PDF-1.4"], "lecture-3.pdf", { type: "application/pdf" });

beforeEach(() => {
  mocks.push.mockReset();
  mocks.saveTopic.mockReset().mockResolvedValue(undefined);
  mocks.extractPdfText.mockReset();
});

afterEach(cleanup);

describe("NewTopicView and the length one check can grade", () => {
  it("says how many numbered lines the notes make", () => {
    render(<NewTopicView />);
    fill(4);
    expect(screen.getByText(`4 / ${LIMITS.notesMaxLines} lines · 28 words`)).toBeInTheDocument();
  });

  it("lets notes at the limit through", () => {
    render(<NewTopicView />);
    fill(LIMITS.notesMaxLines);
    expect(screen.getByRole("button", { name: SAVE })).toBeEnabled();
    expect(screen.queryByText("These notes are too long for one check")).toBeNull();
  });

  it("stops notes one line over the limit, and says why", () => {
    render(<NewTopicView />);
    fill(LIMITS.notesMaxLines + 1);
    expect(screen.getByText("These notes are too long for one check")).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`They come to ${LIMITS.notesMaxLines + 1} numbered lines`))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: SAVE })).toBeDisabled();
    fireEvent.submit(screen.getByRole("button", { name: SAVE }).closest("form")!);
    expect(mocks.saveTopic).not.toHaveBeenCalled();
  });
});

describe("NewTopicView loading a PDF", () => {
  it("offers PDFs among the files it accepts", () => {
    render(<NewTopicView />);
    expect(document.querySelector('input[type="file"]')?.getAttribute("accept")).toContain(".pdf");
  });

  it("puts the text of a PDF with selectable text into the notes, one line per line", async () => {
    mocks.extractPdfText.mockResolvedValue({ pages: 2, lines: ["Photosynthesis", "Occurs in the chloroplasts", "", "Chlorophyll absorbs light energy"] });
    render(<NewTopicView />);
    choose(pdf());
    await waitFor(() => expect(screen.getByLabelText("Notes")).toHaveValue("Photosynthesis\nOccurs in the chloroplasts\n\nChlorophyll absorbs light energy"));
    expect(screen.getByLabelText("Topic")).toHaveValue("lecture-3");
    expect(screen.getByText(`3 / ${LIMITS.notesMaxLines} lines · 9 words`)).toBeInTheDocument();
    expect(screen.queryByText("That didn't work")).toBeNull();
  });

  it("says plainly when a PDF holds no text, which means scanned pages or photos", async () => {
    mocks.extractPdfText.mockResolvedValue({ pages: 3, lines: ["  ", ""] });
    render(<NewTopicView />);
    choose(pdf());
    await waitFor(() => expect(screen.getByText(/has no text to read/)).toBeInTheDocument());
    expect(screen.getByText(/scanned pages or photos/)).toBeInTheDocument();
    expect(screen.getByLabelText("Notes")).toHaveValue("");
  });

  it("says when a PDF cannot be parsed, and keeps nothing", async () => {
    mocks.extractPdfText.mockRejectedValue(new Error("Invalid PDF structure"));
    render(<NewTopicView />);
    choose(pdf());
    await waitFor(() => expect(screen.getByText(/That PDF couldn't be read/)).toBeInTheDocument());
    expect(screen.getByText(/Invalid PDF structure/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Load a file" })).toBeEnabled();
  });
});
