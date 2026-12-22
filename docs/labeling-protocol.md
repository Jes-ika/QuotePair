# Labeling protocol (eval sets A and B)

Goal: measure how often QuotePair flags the right gap — without contaminating the number.

## Sets

- **Set A — development, 20 explanations.** Prompt tuning happens ONLY here.
- **Set B — held-out, 15 explanations.** Prompts are frozen before Set B is ever run. The
  reported accuracy figure comes from Set B alone.

## Where explanations come from

- 8 pilot participants x 2 topics = 16 recordings (Jan 4-5)
- ~10 self-recorded explanations (Dec 30 - Jan 3)
- ~9 recruited extras (Jan 6-10)

Explanations entering Set B must be recorded fresh (not reuse of Set A material, not retakes
of the same person-topic).

## Labeling rules

1. **Label before seeing the model's output for that explanation.** Ground truth is written
   from the notes + transcript alone. If a model output has already been generated for an
   explanation, it cannot enter Set B.
2. A label is the list of true gaps: sub-concepts the notes cover that the explanation missed
   (missing), and statements that conflict with the notes (contradicts). Phrasing that the
   notes neither support nor contradict is labeled not_in_notes only if it asserts something
   checkable.
3. Label format: `eval/set-X/<id>/label.json` — `{gaps: [{kind, note_quote, expected}]}`,
   committed with a timestamp before any model run on that set.
4. Optional second pass by a different reader for the first 10 labels; disagreements resolved
   by discussion and documented.

## Freeze discipline

- Prompts live in `lib/prompts.ts`. On Jan 10, after tuning on Set A only: `git tag
  prompt-freeze` and copy the prompt files verbatim into `eval/frozen-prompts/`.
- `tools/eval.ts` runs ONLY from `eval/frozen-prompts/`. Results file records the tag hash.
- Set B labels are committed before the frozen run; commit order is the audit trail.

## Reporting

Report on Set B: precision and recall of gap flags, count of misses (unflagged true gaps),
count of fabricated flags (flagged gaps not in labels). Set A numbers may appear only if
labeled "development set". No aggregate claims beyond these counts.
