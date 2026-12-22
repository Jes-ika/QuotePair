# QuotePair

An explanation-checker for exam prep. You upload your course notes, explain the topic out
loud, and every verdict comes with a **paired citation**: a verbatim quote of what you said
next to the verbatim note line it rests on — both verified in code as exact substrings of
their sources. The app's gap-flagging accuracy is measured on a blind-labeled held-out set
and published, misses included.

Status: building (Cosmo Hacks 2026, Dec 19 2026 - Jan 18 2027). Docs in `docs/`.

## Stack

Next.js (App Router) + TypeScript + Tailwind, IndexedDB (local-first, no accounts), GLM via
OpenAI-compatible endpoint, vitest.

## Run

```bash
npm install
cp .env.example .env.local   # add your LLM key
npm run dev
```

Detailed setup, features, AI-use disclosure, and measured accuracy land here before the
submission deadline.
