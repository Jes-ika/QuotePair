# Evaluation sets

Each set is a directory of labelled explanations. `docs/labeling-protocol.md`
is the rulebook; this is where its files live.

```
eval/
  set-a/a01/transcript.txt   what the student said (after correcting the speech recognition)
  set-a/a01/notes.txt        the notes it was checked against
  set-a/a01/label.json       the label, written by a person before the grader saw this explanation
  set-b/...                  the held-out set: run once, at the frozen prompts
  frozen-prompts/            verbatim copies of the grading files at the tag `prompt-freeze`
  results/                   what `npm run eval` wrote, newest last
```

## From a check in the app to a labelled example

1. The student opens the saved check and presses **Export this check**.
2. `npm run eval-import -- set-a <exported file>` copies what was said and the
   notes, and writes an **empty** label.
3. Print the numbered lines and label them by hand:
   `npm run segment -- eval/set-a/a01/transcript.txt eval/set-a/a01/notes.txt`.
   Fill in `notes` (one status per notes line that states something, skipping
   titles), `claims`, `labeledAt` and `labeler`.
4. `npm run eval -- set-a` scores every labelled example three times and prints
   the protocol's six numbers with their raw counts.

A check that has already been graded can only enter `set-a`: it has seen the
grader's output, so it is development material. For `set-b`, record the
explanation and stop at the transcript review without pressing "Check".
