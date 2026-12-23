# Labelling protocol (eval sets A and B)

Goal: measure how often QuotePair flags the right gap, without contaminating
the number.

## How a prediction and a label are matched

The app splits the transcript into numbered lines (t1, t2, ...) and the notes
into numbered lines (n1, n2, ...) with `src/lib/segment.ts`. The grader points
at those line numbers. So labels are written on the **same numbered lines**,
and matching is exact line equality, with no judgement call at scoring time.

| App verdict            | Label it corresponds to                                   |
| ---------------------- | --------------------------------------------------------- |
| `covered` / `partial` / `contradicts` | notes line n: status covered / partial / contradicted, addressed by transcript line(s) t |
| `missing`              | notes line n: status missing                              |
| `not_in_notes`         | transcript line t: a checkable claim the notes don't cover |

The app keeps at most one verdict per notes line, apart from several
`contradicts`. When its grader sends verdicts that disagree about a line (a
`missing` beside a `covered`), the app shows the flag and drops the
reassurance, so that is the prediction that gets scored.

## Sets

- **Set A: development, 20 explanations.** Prompt tuning happens ONLY here.
- **Set B: held-out, 15 explanations.** The prompts and the segmenter are
  frozen before Set B is ever run. The reported accuracy comes from Set B
  alone.

An explanation can enter Set B only if **no model output has ever been
generated for it**. In practice: record it, get the transcript, and stop at
the transcript review screen without pressing "Check". If an explanation has
been checked in the app, it belongs to Set A.

## Where explanations come from

- Pilot sessions (Jan 4-5): participants' explanations. These are checked in
  the app during the pilot, so they are Set A.
- Self-recorded and recruited explanations for Set B (Jan 6-10): recorded,
  transcribed, copied, and not checked.

## Labelling rules

1. **Label before seeing the model's output for that explanation.** The
   labeler works from the numbered transcript and the numbered notes only.
   `tools/segment.mts` prints both with their line numbers.
2. **Walk the notes line by line.** For every notes line that states an idea
   (skip headings and titles), record one status:
   - `covered`: the student states the idea.
   - `partial`: the student addresses it but leaves out something that line
     states.
   - `contradicted`: something the student said conflicts with it.
   - `missing`: the student never addresses it.
   For covered, partial and contradicted, list the transcript line number(s)
   that address it.
3. **Walk the transcript line by line.** Record a transcript line as a
   `not_in_notes` claim only if it asserts a specific, checkable fact that no
   notes line supports or contradicts.
4. Small wording differences and simplifications are `covered`. A line is
   `partial` only if a concrete piece of the notes line is absent.
5. Fillers, false starts and self-corrections are ignored: label what the
   student settled on.
6. First 10 labels get a second reader. Disagreements are discussed and the
   resolution noted in the label file. The second reader's independent count
   is reported as inter-rater agreement.
7. **A label counts only when a person has checked every line.** A model may
   help draft a label, and the file must then say so (`"draftedBy": "ai"`),
   but the builder reads each line against the numbered text before signing
   it (`"verifiedBy"`). The held-out tool refuses any label nobody has signed.
   Write-ups say "labels drafted with AI help and verified by the builder"
   where that is what happened, never "hand-labelled" alone.
8. **A line is addressed when the student states at least one thing that
   line states**, even in other words ("it gives off oxygen" addresses a line
   that ends "releasing O2"). Addressed but incomplete is `partial`; only a
   line nothing of which was stated is `missing`. Every item of a list in the
   notes line has to be said for the line to be `covered`.

## Label file

`eval/set-X/<id>/label.json`:

```json
{
  "id": "b03",
  "title": "Paging and segmentation",
  "labeledAt": "2027-01-09T18:40:00+05:30",
  "labeler": "JT",
  "draftedBy": "human",
  "verifiedBy": "JT",
  "secondReader": null,
  "notes": [
    { "n": 2, "status": "covered", "t": [3] },
    { "n": 5, "status": "missing" },
    { "n": 7, "status": "contradicted", "t": [9] }
  ],
  "claims": [{ "t": 11 }]
}
```

alongside `transcript.txt` and `notes.txt`. Labels are committed before the
frozen run; commit order is the audit trail.

## From a check in the app to a labelled example

The app stores everything in the browser, so a check leaves it only through
**Export this check** on the saved check. `npm run eval-import -- set-a <file>`
copies what was said and the notes and writes an empty label;
`npm run segment -- <transcript.txt> <notes.txt>` prints the numbered lines to
label from; `npm run eval -- set-a` scores the set. A check that has already
been graded can only enter Set A. `eval/README.md` has the details.

## Freeze discipline

- Six files decide what the grader predicts: the words it is told
  (`src/lib/prompts.ts`), how text is split into lines (`segment.ts`), how its
  line references become quotes (`anchors.ts`), which verdicts survive
  (`verdicts.ts`), the pipeline around them (`analyze.ts`: repair, settle
  order, reply budget) and the limits (`limits.ts`). A change to any of the
  six changes predictions.
- On Jan 10, after tuning on Set A only: `git tag prompt-freeze` and copy
  those six files verbatim into `eval/frozen-prompts/`.
- `npm run eval -- set-b` refuses to run unless the tag exists and the six
  source files are byte-for-byte equal to their frozen copies. It records the
  commit, the model name and the reasoning effort in its results file.
- Set B labels are committed before the frozen run, each signed in
  `verifiedBy`.

## Scoring (fixed now, before any run)

A **gap** on a notes line is a label of partial, missing or contradicted. The
app **flags** a notes line if any partial, missing or contradicts verdict
cites it.

Reported on Set B, with raw counts next to every percentage:

1. **Gap flags: precision and recall** over notes lines.
   Precision = flagged lines that are true gaps / all flagged lines.
   Recall = true gaps that were flagged / all true gaps.
2. **Misses** (true gaps with no flag) and **false alarms** (flags on lines
   that are not gaps), each listed by id so they can be inspected.
3. **Kind agreement**: among correctly located flags, the share whose kind
   matches the label exactly. A `missing` flag on a `contradicted` line is
   located right and typed wrong.
4. **`not_in_notes` claims: precision and recall** over transcript lines.
5. **Citation correctness**: among correctly located flags that carry a
   transcript line, the share whose transcript line is one the labeler listed
   (exact), and the share within one line (lenient). Both are reported; exact
   is the headline.
6. **Repairs and discards**: how often the grader's reply needed the repair
   call, and how many verdicts were discarded for unverifiable citations.

A notes line that is `covered` in the label and that the app flags counts as a
false alarm. A notes line the labeler skipped (a title) is never scored.

## Reporting rules

- Set A numbers may appear only labelled "development set".
- No significance tests and no confidence intervals at this size; say "small
  pilot" and give the counts.
- Every number in the README, the Devpost write-up and the video must match
  the results file in the repo.
