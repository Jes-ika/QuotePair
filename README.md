# QuotePair

Explain a topic out loud, from memory. QuotePair shows each point you made
beside the line of **your own notes** that backs it up or contradicts it.

The grader never writes quotes. Your transcript and your notes are each split
into numbered lines, the grader points at lines, and the quote you see is
copied from your own text. A point that can't be tied to a real line is thrown
away, and the report says how many were.

Built for [Cosmo Hacks 2026](https://cosmohacks.devpost.com/) (theme: Tech for
Student & Community Life). Status: core loop working; accuracy measurement and
pilot in progress. See `docs/`.

## Run it

```bash
npm install
cp .env.example .env.local      # then add your key
npm run dev                     # http://localhost:3000
```

Open `http://localhost:3000`, not `127.0.0.1`: in dev mode Next.js treats the
two as different origins and will not load its scripts on the latter.

All settings use the `QP_` prefix and live in `.env.local`:

| Setting | Meaning | Default |
| --- | --- | --- |
| `QP_LLM_API_KEY` | Key for the grader (any OpenAI-compatible chat endpoint) | none |
| `QP_LLM_BASE_URL` | Chat endpoint | `https://api.z.ai/api/paas/v4` |
| `QP_LLM_MODEL` | Model | `glm-5.3-flash` |
| `QP_LLM_REASONING_EFFORT` | How long the model thinks | `low` |
| `QP_STT_PROVIDER` | `glm` (glm-asr, 30 s clips), `openai` (any OpenAI-compatible transcription), or `browser` | `glm` |
| `QP_STT_API_KEY` | Speech key; falls back to `QP_LLM_API_KEY` | |
| `QP_RATE_LIMIT_ANALYZE` / `QP_RATE_LIMIT_TRANSCRIBE` | Requests per client per window | 12 / 40 |
| `QP_RATE_LIMIT_WINDOW_MIN` | Window length in minutes | 10 |
| `QP_DEMO_PASSCODE` | If set, the app asks for this once | none |

The prefix matters: other tools export names like `LLM_API_KEY` into the
shell, and QuotePair must never pick those up. A test pins this.

### Without a key

`QP_LLM_MODEL=mock` uses a built-in stand-in grader that only knows the sample
photosynthesis explanation. Good for seeing the interface; it is not the
product.

`node tools/fake-stt.mjs` is a stand-in speech service for trying the voice
path without a speech key. It doesn't listen to the audio; it answers with
the next line of a canned transcript. Point the app at it with
`QP_STT_PROVIDER=openai`, `QP_STT_BASE_URL=http://127.0.0.1:3199`, and any
`QP_STT_API_KEY`.

`/demo` shows one whole check with no key: the same pipeline runs in the
browser against a stand-in grader that only knows the sample topic, and
nothing is sent anywhere.

Without any speech key the app uses the browser's own speech recognition
(Chrome, Edge, Safari), and typing always works.

GLM-ASR is not covered by the z.ai Coding Plan (that key gets "1113
Insufficient balance or no resource package"), so on a Coding Plan key set
`QP_STT_PROVIDER=browser`, which uses that same browser recognizer. If a
server speech service refuses for good, the app offers the browser's
recognizer on the spot instead of a retry.

## What stays where

Topics, recordings and reports live in the browser (IndexedDB). No accounts.
An explanation is sent to the server only when you ask for a check, and the
server keeps nothing.

## What one check covers

- **Notes:** plain text, a `.txt` / `.md` file, or a PDF with selectable text. A
  PDF is read in the browser by pdf.js, which is loaded only when a PDF is
  opened; the file is not uploaded. Scanned pages and photos have no text to
  read, and the form says so instead of guessing.
- **Notes: up to 30 numbered lines**, about one lecture topic. A line is one
  sentence or bullet. The grader answers with one verdict per line, at about
  105 output tokens and 1.5 seconds each, so more lines would mean a wait the
  request cannot survive. Longer notes are refused with that reason, in the
  form and again on the server, rather than graded halfway without saying so.
- Explanation: 20 to 12,000 characters; up to 3 minutes of speech.
- **One verdict per notes line.** A line is `covered`, `partial`, `contradicts`
  or `missing`, never two at once. Several `contradicts` on one line are
  allowed when several things said about it are wrong. If the grader sends
  verdicts that disagree about a line, the student is shown the flag, not the
  reassurance.

After a check the topic is scheduled like a Leitner card: a clean check moves
the next one further out (1, 2, 4, 8, 16 days), any flag brings it back to
tomorrow, and the home page lists what is due. Once two checks have been made
against the same notes, the topic page shows each notes line's verdicts across
checks — what got fixed and what slipped.

## Checks

```bash
npm test          # unit and component tests
npx tsc --noEmit  # types
npx eslint        # lint
npm run build     # production build
```

To see what the real grader makes of one explanation, through the app's own
pipeline and with the settings in `.env.local`:

```bash
npm run real-check -- seed-photosynthesis sample --runs 3
npm run real-check -- --notes my-notes.txt my-explanation.txt --json out.json
```

## Measure it

`npm run eval -- set-b` grades a labelled, held-out set and prints gap-flag
precision and recall, every miss and false alarm by line, kind agreement,
`not_in_notes` precision and recall, and transcript citation correctness, each
with its raw counts. It refuses to run unless six grading files are
byte-for-byte equal to their frozen copies at the tag `prompt-freeze`, and
unless every label is signed by the person who checked it.
`docs/labeling-protocol.md` is the rulebook; `eval/README.md` is the workflow.

## Layout

- `src/lib/segment.ts` splits text into the numbered lines
- `src/lib/prompts.ts` every word the grader is told
- `src/lib/anchors.ts` turns the grader's line references into quotes
- `src/lib/verdicts.ts` the verdict rules: which citations each kind needs
- `src/lib/analyze.ts` the pipeline: split, ask, resolve, verify, one repair
- (those four, with `limits.ts`, are the files frozen at `prompt-freeze`)
- `src/lib/score.ts` the evaluation numbers, as plain arithmetic over lines
- `src/lib/scheduler.ts` when to explain a topic again
- `src/lib/progress.ts` a topic's notes lines across its checks
- `src/app/api/` three routes: config, analyze, transcribe
- `src/components/` the screens; `ReportView` is the paired-quote report
- `tools/` run the real grader on one explanation; import and score labelled sets
- `docs/` prior art, labelling protocol, pilot plan

## Troubleshooting

**Every `/t/…` page shows `WorkerExitError: Next.js static paths worker exited
with code: 3221225794` in dev, while `/` and `/new` still work.** In dev mode
each load of a dynamic route starts a fresh helper process and discards it;
this error is Windows failing to start that process (`0xC0000142`). It was seen
once after the dev server's process tree had been disturbed, and the exact
trigger is not known. Restart `npm run dev`; a fresh server is unaffected.
Production never starts that helper, so it cannot happen on the deployed site.
