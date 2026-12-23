import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { PasscodeBanner } from "@/components/PasscodeBanner";
import { Wordmark } from "@/components/Wordmark";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "QuotePair", template: "%s · QuotePair" },
  description:
    "Explain a topic out loud, from memory. QuotePair shows each point you made beside the line of your own notes that backs it up or contradicts it.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col">
        <header className="border-b border-line bg-card">
          <nav className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-4 py-3">
            <Link href="/" className="flex items-center gap-2.5 no-underline">
              <Wordmark />
              <span className="font-serif text-lg tracking-tight text-ink">QuotePair</span>
            </Link>
            <Link
              href="/new"
              className="rounded-md px-2 py-1 text-sm font-medium text-ink-soft no-underline transition-colors hover:text-ink"
            >
              Add a topic
            </Link>
          </nav>
        </header>
        <PasscodeBanner />
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">{children}</main>
        <footer className="border-t border-line">
          <p className="mx-auto w-full max-w-5xl px-4 py-6 text-xs leading-relaxed text-ink-faint">
            Topics, recordings and reports stay in this browser. An explanation is sent to the grader only when you
            ask for a check, and nothing is stored on the server.
          </p>
        </footer>
      </body>
    </html>
  );
}
