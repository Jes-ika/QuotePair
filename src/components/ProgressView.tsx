"use client";

import type { TopicProgress } from "@/lib/progress";
import type { VerdictKind } from "@/lib/verdicts";
import { VERDICT_COPY } from "@/lib/verdict-copy";
import { cx } from "./ui";

/**
 * One row per line of the notes, one dot per check, oldest to newest: what the
 * student fixed across checks and what slipped. Shown on the topic page once
 * two checks have been made against the current notes.
 */

const DOT: Record<Exclude<VerdictKind, "not_in_notes">, string> = {
  covered: "bg-ok",
  partial: "bg-warn",
  missing: "border-2 border-gap bg-transparent",
  contradicts: "bg-bad",
};

const LEGEND: [Exclude<VerdictKind, "not_in_notes">, string][] = [
  ["covered", "covered"],
  ["partial", "partly there"],
  ["missing", "not mentioned"],
  ["contradicts", "conflicts with your notes"],
];

function StatusDot({ status, at }: { status: VerdictKind | null; at: number }) {
  if (!status) return <span className="text-ink-faint">–</span>;
  const copy = VERDICT_COPY[status];
  return (
    <span
      title={`${new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}: ${copy.label}`}
      aria-label={copy.label}
      className={cx("mx-auto block h-3 w-3 rounded-full", DOT[status as Exclude<VerdictKind, "not_in_notes">])}
    />
  );
}

export function ProgressView({ progress }: { progress: TopicProgress }) {
  return (
    <details className="mt-10 rounded-xl border border-line bg-card">
      <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold text-ink">
        Progress by line
        <span className="ml-2 font-normal text-ink-faint">· {progress.at.length} checks</span>
      </summary>
      <div className="overflow-x-auto border-t border-line px-4 py-4">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-ink-faint">
              <th scope="col" className="py-1 pr-4 text-left font-medium">
                Line of your notes
              </th>
              {progress.at.map((at) => (
                <th key={at} scope="col" className="px-1 py-1 text-center font-medium">
                  {new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {progress.lines.map((line, index) => (
              <tr key={index} className="border-t border-line/60">
                <th scope="row" className="max-w-72 truncate py-1.5 pr-4 text-left font-normal text-ink-soft">
                  <span className="tnum mr-2 text-xs text-ink-faint">{index + 1}</span>
                  {line.text}
                </th>
                {line.statuses.map((status, check) => (
                  <td key={check} className="px-1 py-1.5 text-center">
                    <StatusDot status={status} at={progress.at[check]!} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-xs leading-relaxed text-ink-faint">
          One row per line of your notes, one dot per check, oldest to newest:{" "}
          {LEGEND.map(([kind, label]) => (
            <span key={kind}>
              <span aria-hidden="true" className={cx("mr-1 inline-block h-2 w-2 rounded-full align-middle", DOT[kind])} />
              {label}
              {kind !== "contradicts" ? " · " : ""}
            </span>
          ))}
          ; – no verdict on that line.
          {progress.againstOlderNotes > 0
            ? ` ${progress.againstOlderNotes} earlier ${
                progress.againstOlderNotes === 1 ? "check was" : "checks were"
              } made against an older version of these notes and ${progress.againstOlderNotes === 1 ? "is" : "are"} left out.`
            : ""}
        </p>
      </div>
    </details>
  );
}
