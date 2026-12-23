"use client";

import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";

/** Small building blocks shared by every screen. */

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

type Variant = "primary" | "secondary" | "ghost" | "danger";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-ink text-paper hover:bg-ink-soft disabled:bg-ink-faint",
  secondary: "bg-card text-ink border border-line hover:border-ink-faint disabled:hover:border-line",
  ghost: "text-ink-soft hover:text-ink hover:bg-paper",
  danger: "text-bad border border-line hover:border-bad",
};

const SIZES = { sm: "px-3 py-1.5 text-sm", md: "px-4 py-2.5 text-sm", lg: "px-6 py-3 text-base" } as const;

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: keyof typeof SIZES;
}

export function Button({ variant = "primary", size = "md", className, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        "inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg font-medium transition-colors",
        "disabled:cursor-not-allowed disabled:opacity-70",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...rest}
    />
  );
}

/** A text link styled as a button, for navigations. */
export function ButtonLink({
  href,
  variant = "primary",
  size = "md",
  className,
  children,
}: {
  href: string;
  variant?: Variant;
  size?: keyof typeof SIZES;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium no-underline transition-colors",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
    >
      {children}
    </Link>
  );
}

type Tone = "neutral" | "said" | "note" | "ok" | "warn" | "bad" | "gap" | "maybe";

const TONES: Record<Tone, string> = {
  neutral: "bg-paper border-line text-ink-soft",
  said: "bg-said-soft border-said-line text-said",
  note: "bg-note-soft border-note-line text-note",
  ok: "bg-ok-soft border-ok/30 text-ok",
  warn: "bg-warn-soft border-warn/30 text-warn",
  bad: "bg-bad-soft border-bad/30 text-bad",
  gap: "bg-gap-soft border-gap/30 text-gap",
  maybe: "bg-maybe-soft border-line text-maybe",
};

/** The small coloured label on a verdict card. */
export function Chip({ tone, className, children }: { tone: Tone; className?: string; children: ReactNode }) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide uppercase",
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** A bordered message box. */
export function Callout({
  tone = "neutral",
  title,
  children,
  className,
}: {
  tone?: Tone;
  title?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("rounded-lg border px-4 py-3 text-sm", TONES[tone], className)}>
      {title ? <p className="mb-1 font-semibold">{title}</p> : null}
      <div className="[&_p]:mb-1 [&_p:last-child]:mb-0">{children}</div>
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cx("spinner h-5 w-5", className)} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/** An inline "still working" line. */
export function LoadingLine({ children }: { children?: ReactNode }) {
  return (
    <p className="flex items-center gap-3 py-6 text-sm text-ink-soft">
      <Spinner />
      {children ?? "Loading…"}
    </p>
  );
}

export function PageTitle({ eyebrow, title, children }: { eyebrow?: ReactNode; title: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-6">
      {eyebrow ? <p className="mb-1 text-xs font-semibold tracking-widest text-ink-faint uppercase">{eyebrow}</p> : null}
      <h1 className="font-serif text-3xl tracking-tight text-ink">{title}</h1>
      {children ? <div className="mt-2 text-ink-soft">{children}</div> : null}
    </header>
  );
}
