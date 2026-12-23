// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "@/lib/limits";
import { NewTopicView } from "./NewTopicView";

const mocks = vi.hoisted(() => ({ push: vi.fn(), saveTopic: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/lib/db", () => ({ newId: () => "topic-1", saveTopic: mocks.saveTopic }));

const lines = (count: number) =>
  Array.from({ length: count }, (_, i) => `- Fact number ${i + 1} about the topic.`).join("\n");

const SAVE = "Save and start explaining";

function fill(count: number) {
  fireEvent.change(screen.getByLabelText("Topic"), { target: { value: "Lecture 3" } });
  fireEvent.change(screen.getByLabelText("Notes"), { target: { value: lines(count) } });
}

beforeEach(() => {
  mocks.push.mockReset();
  mocks.saveTopic.mockReset().mockResolvedValue(undefined);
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
