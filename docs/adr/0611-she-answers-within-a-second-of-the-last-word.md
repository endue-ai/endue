---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# She answers within a second of the person's last word

## Context and Problem Statement

A spoken turn felt slow even when the brain was quick. The line ended only after 1.1 s of silence,
whatever was said; thinking then showed for at least 1.1 s; and her voice began once the whole
reply was in and its first sentence synthesized. A line was also cut at 15 s, so a long dictated
message lost its end. Nothing measured where the time went, so "under a second" could not be held.

## Decision Drivers

* Her first sound (an ack or the answer) within 1 s of the person's last word, the pause that
  ends the line included
* An unfinished line ("메일 쓰고 그리고…") is never cut in the middle; a long line is never cut
* No new network round trip before she speaks: the ack is made or kept on this computer
* The times are measured on every spoken turn and kept on this computer only (ADR 0406)

## Considered Options

* A shorter fixed silence (600 ms): quicker, but cuts every line that pauses mid-thought
* An end-of-line model on the device: best, but a model per language to ship and run
* The end judged by the words heard so far, with three pauses (`endpoint.ts`)

## Decision Outcome

Chosen option: "the end judged by the words heard so far", because the recogniser's words are
already there, every desk language can have its list, and a wrong guess costs a pause, not a cut.

* A line ends after 400 ms of silence when its last word reads complete (요, 다, 줘; a full stop),
  after 2 s when it is plainly unfinished (그리고, 을/를, a connective ending, "and", "the", a
  comma), and after 800 ms otherwise, or before any words. Measured from the last frame heard as
  speech. The 15 s cut becomes a 3-minute guard.
* Thinking shows at least 300 ms, not 1.1 s.
* Her answer streams: `BrainTurnHooks.answer` feeds `ReplyStream`, which gives each finished
  sentence once; her voice says it as it comes (`SpeechQueue`: endue AI one sentence ahead, the
  desk's own voices a batch at a time), and each sentence shows as soul text when her voice begins
  it. A stop or a cut ends the stream there.
* When nothing of the answer can be spoken 150 ms after the line ended and the line goes to the
  brain, she says a short ack from her catalogs ("네, 볼게요"), never the same twice in a row. With
  endue AI's voice each ack is synthesized once in the background and kept in the desk's store; one
  not kept yet is not said, so her voice never changes in a turn. (Since ADR 0883 a kept ack carries
  the voice it was read in and is made again when her answers come in another.) No ack for a hands-free command,
  silence, a failed turn or a typed line. Her answer waits for the ack to end.
* Each turn's times from the last word to the ack's and the answer's first sound are kept (the last
  20, in the desk's store, `eris.latency`); a voice that cannot tell when its sound starts is timed
  from when it was handed the line and marked as about. Settings › Eris voice shows the last run and
  the medians.

### Consequences

* Good, because a scripted turn (complete line, first sentence in 250 ms, 200 ms synthesis) sounds
  in 900 ms, and a late brain gets an ack within 600 ms.
* Good, because "메일 쓰고 그리고 … 보내줘" with a second's pause is one line, and a 40 s line is whole.
* Bad, because the word lists are short and per language: a line that ends on an unknown word waits
  800 ms, and a noun that ends like a particle (문서) waits too unless listed.
* Bad, because a voice that changes its mind about a streamed sentence cannot unsay it; a final reply
  that differs from what streamed adds only what is past the streamed text.
* Bad, because the ack has no soul text (her state stays thinking), and only endue AI clips report
  exactly when they sound; the desk's own voices are timed as about.

## More Information

Issue #1271. Builds on ADR 0610 (her voice through the desk), ADR 0515 (her endue AI voice) and ADR
0601 (her ear between lines). Since ADR 0878 the desk counts how often the recogniser's final words
change the words that stood, which a line still waits for up to `QUICK_FINAL_MS`. The real-room numbers are owed on a Mac (`docs/qa/eris-cut-in.md`).
