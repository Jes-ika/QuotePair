"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  getPasscode,
  loadConfig,
  PASSCODE_REJECTED_EVENT,
  setPasscode,
} from "@/lib/client-config";
import { useLoaded } from "@/lib/use-loaded";
import { Button } from "./ui";

/**
 * A deployment can require a passcode. When it does and this browser has none
 * (or a wrong one), this banner asks for it once and remembers it.
 */
export function PasscodeBanner() {
  const load = useCallback(() => loadConfig(), []);
  const config = useLoaded(load);
  /** The empty string until a passcode has been saved in this browser. */
  const [saved, setSaved] = useState(() => getPasscode() ?? "");
  const [value, setValue] = useState("");
  const [rejected, setRejected] = useState(false);

  useEffect(() => {
    const onRejected = () => {
      setPasscode("");
      setSaved("");
      setValue("");
      setRejected(true);
    };
    window.addEventListener(PASSCODE_REJECTED_EVENT, onRejected);
    return () => window.removeEventListener(PASSCODE_REJECTED_EVENT, onRejected);
  }, []);

  // Until the config has loaded in the browser there is nothing to show, so
  // the server-rendered page and the first client render agree.
  if (config.status !== "ready" || !config.data.passcodeRequired || saved) return null;

  return (
    <div className="border-b border-line bg-warn-soft">
      <form
        className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-4 py-3 text-sm text-warn"
        onSubmit={(event) => {
          event.preventDefault();
          const passcode = value.trim();
          if (!passcode) return;
          setPasscode(passcode);
          setSaved(passcode);
          setValue("");
          setRejected(false);
        }}
      >
        <p className="flex-1 basis-64">
          {rejected
            ? "That passcode was not accepted. Ask whoever shared this link for the right one."
            : "This deployment is private. Enter the passcode you were given to check explanations."}
        </p>
        <label className="flex items-center gap-2">
          <span className="sr-only">Passcode</span>
          <input
            type="password"
            autoComplete="off"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="Passcode"
            className="rounded-lg border border-line bg-card px-3 py-1.5 text-ink"
          />
        </label>
        <Button type="submit" variant="secondary" size="sm" disabled={!value.trim()}>
          Save
        </Button>
        <Link href="/" className="text-ink-soft underline">
          Back to topics
        </Link>
      </form>
    </div>
  );
}
