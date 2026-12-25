---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# How each spoken answer ended is kept

Builds on [ADR 0611](0611-she-answers-within-a-second-of-the-last-word.md) (her spoken turn's
times, kept the same way) and [ADR 0827](0827-endue-ai-is-her-only-voice.md) (endue AI is her
only voice).

## Context and Problem Statement

She stopped speaking in the middle of an answer, and nothing on the desk said why. A sentence goes
unsaid for many reasons: endue AI was slow or failed, refused the language, is closed for the person
or rests after an error, the clip would not play, or nothing in it is read aloud. An answer also ends
early when the person cuts in, presses the talk key, cancels, or a new turn begins. None of it was
recorded, so a report could not be checked. Her voice also read a list item's mark as a word.

## Decision Drivers

* Each stop has a reason that can be read back afterwards, by the person or by her
* Nothing heard or said is kept: counts and reasons only
* Bounded: a few answers, not a log that grows

## Considered Options

* A record per answer, the last twenty in shell storage, read by a read-only command
* Lines in the desk's log ring
* Nothing; reproduce by hand

## Decision Outcome

Chosen option: "a record per answer", because the log ring turns over within minutes and holds no
reason from the page, while a small record survives a restart and answers "why did you stop?".

* Each answer handed to her voice records its sentences, how many were said, how many were not and
  why (`timeout`, `failed`, `invalid`, `closed`, `signed_out`, `unsupported`, `clip`, `resting`,
  `nothing`), and whether it ran to its end, was cut in on, or was stopped and by what (a new turn,
  the talk key, cancel, a failure). The last twenty stay under `eris.voice-endings`.
* `desk.eris.voice.endings {limit}` reads them, latest first, five by default; read-only, offered
  to her.
* A list item's mark at the start of a sentence ("- ", "1. ") is no longer read aloud.

### Consequences

* Good, because the next "she stopped" can be traced to its reason.
* Bad, because a record does not say what the reason came from on endue AI's side; its error text
  stays in the core's log.

## More Information

Code: `packages/runtime/src/eris/voice-endings.ts`, `cloud-voice.ts`, `talk.ts`, `talk-speak.ts`,
`speech-text.ts`. Tests: `eris/voice-endings.test.ts`, `eris/speech-text.test.ts`.
`docs/ko/desk-structure.md` needs no change.
