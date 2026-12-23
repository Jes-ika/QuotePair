// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPasscode, PASSCODE_REJECTED_EVENT, type AppConfig } from "@/lib/client-config";
import { PasscodeBanner } from "./PasscodeBanner";

const loadConfigMock = vi.fn<() => Promise<AppConfig>>();
vi.mock("@/lib/client-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/client-config")>();
  return { ...actual, loadConfig: () => loadConfigMock() };
});

const config = (over: Partial<AppConfig> = {}): AppConfig => ({
  grader: "mock",
  stt: { available: false, maxChunkSeconds: null },
  passcodeRequired: true,
  limits: { checksPerWindow: 12, windowMinutes: 10 },
  ...over,
});

const PROMPT = "This deployment is private. Enter the passcode you were given to check explanations.";

beforeEach(() => {
  localStorage.clear();
  loadConfigMock.mockReset();
});

afterEach(cleanup);

describe("PasscodeBanner", () => {
  it("renders nothing while the config loads and when no passcode is required", async () => {
    loadConfigMock.mockResolvedValue(config({ passcodeRequired: false }));
    const { container } = render(<PasscodeBanner />);
    expect(container).toBeEmptyDOMElement();
    await waitFor(() => expect(loadConfigMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("asks for the passcode when one is required and none is saved", async () => {
    loadConfigMock.mockResolvedValue(config());
    render(<PasscodeBanner />);
    expect(await screen.findByText(PROMPT)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("goes away as soon as a passcode is saved, and remembers it", async () => {
    loadConfigMock.mockResolvedValue(config());
    render(<PasscodeBanner />);
    const input = await screen.findByLabelText("Passcode");

    fireEvent.change(input, { target: { value: "  lumos  " } });
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    // This is the regression that end-to-end testing caught: the save must
    // re-render, not just write to storage.
    await waitFor(() => expect(screen.queryByLabelText("Passcode")).not.toBeInTheDocument());
    expect(getPasscode()).toBe("lumos");
  });

  it("renders nothing when a passcode is already saved", async () => {
    localStorage.setItem("quotepair.passcode", "lumos");
    loadConfigMock.mockResolvedValue(config());
    const { container } = render(<PasscodeBanner />);
    await waitFor(() => expect(loadConfigMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("comes back with an explanation when the server rejects the saved passcode", async () => {
    localStorage.setItem("quotepair.passcode", "wrong");
    loadConfigMock.mockResolvedValue(config());
    render(<PasscodeBanner />);
    await waitFor(() => expect(loadConfigMock).toHaveBeenCalled());
    expect(screen.queryByLabelText("Passcode")).not.toBeInTheDocument();

    window.dispatchEvent(new Event(PASSCODE_REJECTED_EVENT));

    expect(await screen.findByText(/That passcode was not accepted/)).toBeInTheDocument();
    expect(getPasscode()).toBe("");
  });

  it("clears the not-accepted message once a new passcode is saved", async () => {
    loadConfigMock.mockResolvedValue(config());
    render(<PasscodeBanner />);
    const input = await screen.findByLabelText("Passcode");
    window.dispatchEvent(new Event(PASSCODE_REJECTED_EVENT));
    await screen.findByText(/That passcode was not accepted/);

    fireEvent.change(input, { target: { value: "right" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByLabelText("Passcode")).not.toBeInTheDocument());
    expect(getPasscode()).toBe("right");
  });
});
