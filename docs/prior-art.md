# Prior art scan (2026-12-23)

Why this exists: two Devpost projects already use the teach-back concept and one is literally
named TeachBack; ReExplain does upload-PDF-and-teach-back; Avidnote cites AI answers to your
sources. QuotePair's claims must be scoped to what is actually ours.

## Landscape

| Product | What it does | What it does NOT do (per public materials, checked 2026-12-23) |
|---|---|---|
| TeachBack AI (Devpost, teachback-ai-heo8ay) | add notes, explain in own words, AI finds gaps | no machine-verified quote pairing per verdict; no published accuracy |
| TeachBack w/ Pip (Devpost, teachback-lxzeui) | teach to an AI "curious learner" in browser, see covered/missed ideas | same as above |
| ReExplain (Product Hunt) | upload a PDF, choose an idea, teach it back; AI plays curious learner | feedback not cited line-by-line to your material; no error-rate reporting |
| Avidnote | research note-taking; "AI answer cited to your own sources" | cites AI *answers*, does not grade the *student's spoken explanation*; no accuracy publication |
| NotebookLM | upload sources, ask/generate summaries, Q&A | passive consumption — the student never explains; no verdicts on the student |
| Feynman-technique AI tutors (category) | prompt you to explain aloud, give feedback | concept-library ground truth rather than your course notes; no verifiable citations |

## Our claims (hedged, scoped)

1. **Paired citations that the grader cannot write.** The student's transcript
   and notes are each split into numbered lines. The grader only points at line
   numbers (and may add a short phrase from that line to highlight); the quote
   shown to the student is taken from the student's own text, then re-verified
   as a substring. Which citations a verdict needs depends on its kind
   (covered/partial/contradicts need both; missing needs a notes line only;
   not_in_notes needs a transcript line only). A verdict that cannot supply a
   required line is discarded, never relabelled. We have not found another
   study tool that does this; absence in our search is not proof of being
   first.
2. **Published, blind-labeled held-out error rate.** Precision/recall of gap flags on 15
   hand-labeled explanations the prompts were never tuned on. Consumer study apps do not
   publish error rates at all.
3. **User-visible STT correction.** The transcript is editable before analysis; speech
   recognition is treated as a fallible input stage, not ground truth.

Anything not on this list is presumed taken. Update this file before adding any "we're the
only ones who..." sentence to the README, Devpost, or the video.
