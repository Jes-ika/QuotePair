# Pilot plan (n≈8, within-subject, counterbalanced)

Honest small pilot. Purpose: evidence that explaining into QuotePair beats rereading for
retention a week later. No significance claims at this n.

## Design

- Two matched topics from one course the participants share. Pick topics NOT yet taught this
  semester (both unfamiliar at baseline). Candidates (pick per syllabus):
  OS: paging vs segmentation; DBMS: indexing vs normalization; Networks: TCP congestion
  control vs routing algorithms; Economics: elasticity vs consumer surplus.
- Condition APP: study topic with QuotePair — read notes once, then explain twice into the app,
  read the paired-quote verdicts, re-explain the flagged gaps (~15 min total).
- Condition REREAD: study the other topic the same number of minutes by rereading the notes
  (~15 min).
- **Counterbalanced**: participants 1,3,5,7 do APP on topic A and REREAD on topic B;
  participants 2,4,6,8 the reverse. This kills order effects.
- Immediate measure: 5 short-answer questions per topic, right after both study blocks
  (questions written before sessions, identical for everyone, scoring rubric fixed in advance).
- Delayed measure: the same 5+5 questions again Jan 11-12 (7 days). Primary comparison is the
  delayed score, since retrieval-practice effects grow with delay.
- Sessions Jan 4-5 (~35 min per participant); delayed quiz Jan 11-12 (~10 min).

## Data kept (anonymized)

Participant ID, condition assignment, immediate and delayed per-topic scores (0-5 each),
time spent per condition. Nothing else. Audio stays in the browser (IndexedDB); we export
only transcripts the participant agrees to share, anonymized, for the eval sets.

## Consent points (read at start, checkbox on the form)

Voluntary, anonymous, can stop anytime, results may appear (anonymized) in a hackathon
submission and its write-ups.

## Recruiting

Message (see pilot-recruit-message.md) goes out Dec 23-26. Target 8 confirmed + 2 spares.
Replacement rule: if a participant misses the delayed quiz, they're dropped and a spare's data
is used; report final n.
