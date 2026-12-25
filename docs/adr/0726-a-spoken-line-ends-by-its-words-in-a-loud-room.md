---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# A spoken line ends by its words in a loud room

Amends [ADR 0611](0611-she-answers-within-a-second-of-the-last-word.md) (she answers within a
second of the last word).

## Context and Problem Statement

Since ADR 0611 a spoken line ends after a pause that depends on how its words end: 0.4 s after a
line that reads complete, 2 s after one that is plainly unfinished. What counts as a pause, though,
was a fixed level: the mean of the nine sound bands under 0.1. In a room with a fan, music or a
second voice the level never fell under it, so the pause never came and she listened on until the
180 s guard, while the person waited for her to start. A voice under the level was the other way
round: its words came, but she ended the line as if nothing had been said. And her answer was
never spoken as it streamed: the counted deps of her spoken turn dropped the answer so far and the
line's voice (`metrics/eris.ts`, `eris/undo.ts`), so she stayed silent until the whole turn ended
and a spoken number reached the voice check without the voice. How does she tell the end of a line
in a loud room, and when does a sound with no words end her listening?

## Decision Drivers

* The person stops talking, and she starts: no click, no second word
* A long dictated line is still never cut while its words come (ADR 0611)
* Nothing new leaves the computer and no model is asked: the recogniser's words are already here

## Considered Options

* A noise floor that follows the room, and the words as a second sign of speech
* A voice activity model on the device
* A shorter guard than 180 s

## Decision Outcome

Chosen option: "a noise floor that follows the room, and the words", because both signs are
already in every frame, it costs nothing, and it can be tested frame by frame. A model would be a
download and another engine for what the words already say; a shorter guard would cut long lines.

* `eris/line-end.ts` (`LineWatch`) judges each frame. A sound is speech when it is over 0.1 and
  over the room's floor by 0.08. The floor starts at silence and rises toward a steady sound with a
  3 s time constant, only while no new word came for a second, so a person who speaks does not
  raise it.
* New words are speech too: the line goes on while they come, even under the level.
* Words that stood still for the line's pause plus 1.5 s end the line however loud the room is.
* A sound with no words for 8 s is the room: the listen ends as one that heard nothing.
* The counted deps pass the answer so far and the line's voice on, so her reply is spoken as it
  streams again (ADR 0611) and a spoken number is checked against the person's voice (ADR 0613).

### Consequences

* Good, because in a loud room a line ends about two seconds after its last word at the latest.
* Good, because a quiet voice is heard by its words.
* Bad, because a person who pauses mid-line for longer than the pause plus 1.5 s in a loud room is
  cut there; in a quiet room the level still waits for them as before.

### Confirmation

`packages/runtime/src/eris/talk.endpoint.test.ts` (a fan's hum, a sound without words, a quiet
voice, and ADR 0611's cases), `packages/runtime/src/metrics/eris.test.ts` and
`packages/runtime/src/eris/undo.test.ts` (the answer so far and the voice passed on).
