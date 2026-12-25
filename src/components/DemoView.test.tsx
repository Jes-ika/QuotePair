// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SAMPLE_TRANSCRIPT } from "@/lib/seed-topics";
import { DemoView } from "./DemoView";

const RUN = "Run the check";

afterEach(cleanup);

describe("DemoView", () => {
  it("runs the canned check in the browser and shows the paired report", async () => {
    render(<DemoView />);
    const box = screen.getByRole("textbox") as HTMLTextAreaElement;
    expect(box.value).toBe(SAMPLE_TRANSCRIPT);

    fireEvent.click(screen.getByRole("button", { name: RUN }));
    expect(await screen.findByText("Where photosynthesis happens")).toBeTruthy();
    expect(screen.getByText("Contradicts your notes")).toBeTruthy();
    expect(screen.getAllByText("You said").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Your notes say").length).toBeGreaterThan(0);
  });

  it("re-grades an edited explanation: fix the planted error and the conflict is gone", async () => {
    render(<DemoView />);
    fireEvent.change(screen.getByRole("textbox"), {
      target: {
        value:
          "Chlorophyll absorbs light energy, and green light is reflected, so leaves look green. Carbon dioxide and water go in, and glucose comes out and is stored as starch. All of it happens in the chloroplasts.",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: RUN }));

    await waitFor(() => expect(screen.getByText("What you said")).toBeTruthy());
    expect(screen.queryByText("Contradicts your notes")).toBeNull();
    expect(screen.queryByText("Where photosynthesis happens")).toBeNull();
  });

  it("says what went wrong instead of showing a half report", async () => {
    render(<DemoView />);
    // Names both topics the stand-in treats as missing and none of its other
    // keywords, so it has no verdict left to give.
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "The Calvin cycle sits in the stroma, and the rate is limited by light intensity." },
    });
    fireEvent.click(screen.getByRole("button", { name: RUN }));
    await waitFor(() => expect(screen.getByText("The check didn't go through")).toBeTruthy());
    expect(screen.queryByText("You said")).toBeNull();
  });
});
