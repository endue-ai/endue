---
status: accepted
date: 2026-12-16
decision-makers: Team endue
---

# A listen with no voice in it is written down only on the device

Amends [ADR 0515](0515-eris-hears-and-speaks-through-endue-ai.md) (endue AI hears and speaks for her)
and [ADR 0730](0730-the-decision-model-shapes-the-turn-and-her-ear-hears-on-the-device-first.md)
(her ear hears on the device first).

## Context and Problem Statement

With the cloud voice on, her spoken ear keeps the turn's audio and, when the device's recogniser
wrote no words, sends it to endue AI to be written down (ADR 0730): a language or a voice the device
could not take. The ear could not tell that case from silence. A listen that ended with nobody
speaking closed with no words too, so its whole audio went to endue AI, and when the turn had
already ended the answer was thrown away. Kept listening (ADR 0711) in a quiet room opens her ear
again every eight seconds, so it sent about 8 s of silence each time: 7 calls and 56 s of audio a
minute, all paid and all discarded. A follow-up window (ADR 0601) that passed in silence, a click
with nothing said and a turn stopped while it listened each sent one more. Where should the line
between "the device could not take this voice" and "there was no voice" be drawn?

## Decision Drivers

* Silence and a turn no one reads cost nothing and leave nothing with endue AI
* A voice the device could not write down still reaches endue AI, as ADR 0730 meant
* One judgement of whether the person spoke, not a second threshold beside it
* Testable frame by frame, without a microphone

## Considered Options

* The turn tells the ear whether a voice was heard (`close(voiced)`), from the line watch
* A level gate inside the ear: send only audio with enough loud frames
* Trim the silence and send only the voiced part

## Decision Outcome

Chosen option: "the turn tells the ear whether a voice was heard", because her turn already
decides, frame by frame, whether the person said something and whether a long sound with no words
was only the room (`line-end.ts`, ADR 0611, ADR 0726). A second level gate in the ear would be a
second answer to the same question; trimming would still send noise.

* `Ear.close(voiced?)`: `voiced` false says no voice was heard in it, or no one reads its words. The
  bridge's ear (`ear-capture.ts`) then returns the device's words and asks endue AI nothing. Left
  out, it is true, as before.
* `LineWatch.voiced`: the person's voice was heard, not the room's sound alone (a sound with no
  words for `NO_WORDS_MS`).
* `talk.ts`: the line's ear closes with `voiced` when its words become the line; every ear whose
  words are thrown away (a lapse in kept listening or a follow-up window, a stop, an ear that opened
  late) closes with false. `barge.ts`'s `past` passes it on.

### Consequences

* Good, because kept listening, a follow-up window and a click in a quiet room send nothing; a
  minute of silence went from 7 calls to none.
* Good, because silence no longer reaches a recogniser that may write a greeting into it.
* Bad, because a voice too quiet for the line watch to count, which the device also missed, is not
  rescued by endue AI; it was not heard as a line before either.
* Neutral: a voice the device wrote no words for (a cough, another language) still goes to endue AI
  once, as ADR 0730 decided.

### Confirmation

`packages/runtime/src/eris/talk.quiet.test.ts`: her turn over the bridge's microphone with the cloud
voice on, through kept listening, a follow-up window, a click, a stop and a room sound with no voice,
and a voice with no device words.

## More Information

Issue #1561.
