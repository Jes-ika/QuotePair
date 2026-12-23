"use client";

import { Fragment, useState } from "react";
import { locateQuote } from "@/lib/highlight";
import type { AnalysisResult } from "@/lib/types";
import {
  countsOf,
  describeModel,
  sortForDisplay,
  tallyOf,
  VERDICT_COPY,
  verdictKey,
  type Tone,
} from "@/lib/verdict-copy";
import type { VerifiedQuote, VerifiedVerdict } from "@/lib/verdicts";
import { Callout, Chip, cx } from "./ui";

interface ReportViewProps {
  result: AnalysisResult;
  /** Verdicts the student marked as wrong, as `${kind}:${concept}`. */
  disagreements: readonly string[];
  onToggleDisagreement?: (key: string) => void;
}

type Side = "t" | "n";
interface Focus {
  side: Side;
  unit: number;
}

const BORDER: Record<Tone, string> = {
  ok: "border-ok/40",
  warn: "border-warn/40",
  bad: "border-bad/40",
  gap: "border-gap/40",
  maybe: "border-line",
};

const idea = (n: number): string => (n === 1 ? "idea" : "ideas");

/** The report: every verdict as a pair of quotes, flags first. */
export function ReportView({ result, disagreements, onToggleDisagreement }: ReportViewProps) {
  const counts = countsOf(result);
  const ordered = sortForDisplay(result);
  const flags = ordered.filter((verdict) => verdict.kind !== "covered");
  const covered = ordered.filter((verdict) => verdict.kind === "covered");
  const [focus, setFocus] = useState<Focus | null>(null);

  /** Opens the matching transcript or notes viewer on one line. */
  function showLine(side: Side, unit: number): void {
    setFocus({ side, unit });
    document.getElementById(viewerId(side))?.setAttribute("open", "");
    requestAnimationFrame(() => {
      document
        .getElementById(lineId(side, unit))
        ?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    });
  }

  return (
    <div>
      <div className="mb-6">
        <p className="text-sm text-ink-soft">
          {tallyOf(counts).map((part, index) => (
            <Fragment key={part.label}>
              {index > 0 ? <span aria-hidden="true"> · </span> : null}
              <strong className="font-semibold text-ink">{part.n}</strong> {part.label}
            </Fragment>
          ))}
        </p>
        {result.summary ? <p className="mt-2 font-serif text-lg leading-relaxed text-ink">{result.summary}</p> : null}
        <p className="mt-2 text-xs text-ink-faint">
          Checked by {describeModel(result.meta.model)}. Every quote below is copied from your own text.
        </p>
      </div>

      {result.dropped.length > 0 ? (
        <Callout tone="neutral" className="mb-4">
          <p>
            {result.dropped.length} suggested {result.dropped.length === 1 ? "point was" : "points were"} discarded:{" "}
            {result.dropped.length === 1 ? "its" : "their"} line references could not be tied to a real line of your
            explanation or notes.
          </p>
        </Callout>
      ) : null}

      {flags.length === 0 ? (
        <Callout tone="ok" className="mb-4">
          <p>Nothing to review. Every point the grader raised is covered by your notes.</p>
        </Callout>
      ) : (
        <div className="space-y-4">
          {flags.map((verdict) => (
            <VerdictCard
              key={verdictKey(verdict.kind, verdict.concept)}
              verdict={verdict}
              disputed={disagreements.includes(verdictKey(verdict.kind, verdict.concept))}
              onToggle={onToggleDisagreement}
              onShowLine={showLine}
            />
          ))}
        </div>
      )}

      {covered.length > 0 ? (
        <details className="group mt-4 rounded-xl border border-line bg-card" open={flags.length === 0}>
          <summary className="cursor-pointer select-none px-4 py-3 text-sm font-medium text-ok">
            {covered.length} {idea(covered.length)} you&apos;ve got down
          </summary>
          <div className="space-y-3 border-t border-line px-4 py-4">
            {covered.map((verdict) => (
              <VerdictCard
                key={verdictKey(verdict.kind, verdict.concept)}
                verdict={verdict}
                disputed={disagreements.includes(verdictKey(verdict.kind, verdict.concept))}
                onToggle={onToggleDisagreement}
                onShowLine={showLine}
                compact
              />
            ))}
          </div>
        </details>
      ) : null}

      <div className="mt-8 space-y-3">
        <LinesViewer side="t" title="What you said" tone="said" lines={result.units.t} focus={focus} />
        <LinesViewer side="n" title="Your notes" tone="note" lines={result.units.n} focus={focus} />
      </div>
    </div>
  );
}

const viewerId = (side: Side): string => `qp-lines-${side}`;
const lineId = (side: Side, unit: number): string => `qp-line-${side}-${unit}`;

function VerdictCard({
  verdict,
  disputed,
  onToggle,
  onShowLine,
  compact = false,
}: {
  verdict: VerifiedVerdict;
  disputed: boolean;
  onToggle?: (key: string) => void;
  onShowLine: (side: Side, unit: number) => void;
  compact?: boolean;
}) {
  const copy = VERDICT_COPY[verdict.kind];
  return (
    <article className={cx("rounded-xl border bg-card p-4 sm:p-5", BORDER[copy.tone], compact && "p-3 sm:p-4")}>
      <header className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Chip tone={copy.tone}>{copy.label}</Chip>
        <h3 className="text-base font-semibold text-ink">{verdict.concept}</h3>
      </header>

      <div className="grid gap-3 md:grid-cols-2">
        <QuotePanel side="t" quote={verdict.transcriptQuote} verdict={verdict} onShowLine={onShowLine} />
        <QuotePanel side="n" quote={verdict.noteQuote} verdict={verdict} onShowLine={onShowLine} />
      </div>

      <p className="mt-3 text-sm leading-relaxed text-ink">{verdict.explanation}</p>
      {verdict.drillPrompt ? (
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
          <span className="font-semibold text-ink">Try again: </span>
          {verdict.drillPrompt}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs">
        <span className="text-ink-faint">{copy.line}</span>
        {onToggle ? (
          <button
            type="button"
            onClick={() => onToggle(verdictKey(verdict.kind, verdict.concept))}
            className={cx(
              "cursor-pointer rounded-md border px-2 py-1 transition-colors",
              disputed
                ? "border-gap/40 bg-gap-soft text-gap"
                : "border-line text-ink-soft hover:border-ink-faint hover:text-ink",
            )}
            aria-pressed={disputed}
          >
            {disputed ? "Marked as disputed" : "I disagree with this"}
          </button>
        ) : null}
      </div>
    </article>
  );
}

function QuotePanel({
  side,
  quote,
  verdict,
  onShowLine,
}: {
  side: Side;
  quote: VerifiedQuote | null;
  verdict: VerifiedVerdict;
  onShowLine: (side: Side, unit: number) => void;
}) {
  const title = side === "t" ? "You said" : "Your notes say";
  const palette = side === "t" ? "border-said-line bg-said-soft" : "border-note-line bg-note-soft";
  const label = side === "t" ? "text-said" : "text-note";

  // A verdict kind with no quote on this side is expected, not a failure.
  const notApplicable = (side === "t" && verdict.kind === "missing") || (side === "n" && verdict.kind === "not_in_notes");
  if (!quote || notApplicable) {
    return (
      <div className={cx("rounded-lg border border-dashed px-3.5 py-3", palette)}>
        <p className={cx("text-[11px] font-semibold tracking-widest uppercase", label)}>{title}</p>
        <p className="mt-1 text-sm text-ink-soft italic">
          {side === "t" ? "You didn't mention this." : "No line in your notes covers this."}
        </p>
      </div>
    );
  }

  const text = quote.context ?? quote.text;
  const located = quote.scope === "phrase" ? locateQuote(quote.text, text) : null;
  const note =
    quote.scope === "unit"
      ? "Whole line quoted"
      : quote.tier === "normalized"
        ? "Matched ignoring spacing"
        : quote.tier === "ci_normalized"
          ? "Matched ignoring spacing and capitalisation"
          : null;

  return (
    <div className={cx("rounded-lg border px-3.5 py-3", palette)}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <p className={cx("text-[11px] font-semibold tracking-widest uppercase", label)}>{title}</p>
        {quote.unit !== null ? (
          <button
            type="button"
            onClick={() => onShowLine(side, quote.unit as number)}
            className="cursor-pointer rounded text-xs text-ink-faint underline decoration-line underline-offset-2 hover:text-ink"
          >
            line {quote.unit + 1}
          </button>
        ) : null}
      </div>
      <p className="font-serif text-[15px] leading-relaxed text-ink">
        {located ? (
          <>
            {located.before}
            <mark className={cx("rounded-sm px-0.5 font-semibold", side === "t" ? "bg-said-line" : "bg-note-line")}>
              {located.match}
            </mark>
            {located.after}
          </>
        ) : (
          text
        )}
      </p>
      {note ? <p className="mt-1 text-[11px] text-ink-faint">{note}.</p> : null}
    </div>
  );
}

function LinesViewer({
  side,
  title,
  tone,
  lines,
  focus,
}: {
  side: Side;
  title: string;
  tone: "said" | "note";
  lines: string[];
  focus: Focus | null;
}) {
  const label = tone === "said" ? "text-said" : "text-note";
  const highlight = tone === "said" ? "bg-said-soft" : "bg-note-soft";
  return (
    <details id={viewerId(side)} className="rounded-xl border border-line bg-card">
      <summary className={cx("cursor-pointer select-none px-4 py-3 text-sm font-semibold", label)}>
        {title}
        <span className="ml-2 font-normal text-ink-faint">· {lines.length} lines</span>
      </summary>
      <ol className="space-y-1 border-t border-line px-3 py-3 text-sm">
        {lines.map((line, unit) => (
          <li
            key={unit}
            id={lineId(side, unit)}
            className={cx("flex gap-3 rounded-lg px-2 py-1 transition-colors", focus?.side === side && focus.unit === unit && highlight)}
          >
            <span className="tnum w-7 shrink-0 pt-0.5 text-right text-xs text-ink-faint">{unit + 1}</span>
            <span className="leading-relaxed text-ink">{line}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}
