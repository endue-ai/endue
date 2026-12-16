---
status: accepted
date: 2026-12-17
decision-makers: Team endue
---

# Her threads sound softly, and never over a voice

Extends [ADR 0602](0602-her-earcons-are-made-on-the-computer-and-stay-quiet.md) (her earcons) and
[ADR 0698](0698-a-spoken-turn-sounds-heard-thinking-and-answer.md) (a spoken turn's sounds) to the
threads of her work ([ADR 0760](0760-her-work-runs-on-threads-outside-the-windows-it-uses.md),
[ADR 0767](0767-her-work-shows-rich-calm-or-not-and-the-task-panel-points-at-it.md)).

## Context and Problem Statement

Her threads show where her work goes, but only to someone looking: with reduced motion, with the
desk behind other apps, or with the person's eyes on another screen, a thread that reaches a window,
a value that comes back or a step that fails passes unnoticed. Her earcons already say what she does
without a look. Sounds for every change of every thread, though, would chatter over her voice and
the person's, and over each other when six threads change at once. Which changes sound, how, and
when do they keep quiet?

## Decision Drivers

* Heard without a look, never in the way of a voice
* Softer than every other earcon of hers: these are background
* At most one at a time, the most telling one
* Calm is calm; off is off; the person's switch for her sounds covers them
* Reduced motion keeps them: they are how the work is heard when nothing moves

## Considered Options

* Three soft earcons on three changes, one at a time, never over a voice
* An earcon for every change of every thread
* No sounds for the threads

## Decision Outcome

Chosen option: "three soft earcons on three changes", because those are the moments the plan names
(it reaches its place, a value comes back, it is cut) and the rest is seen, not heard.

* `reached`, a tick (1760 Hz, 30 ms), when a thread reaches its place; `value`, two soft rising
  notes, when a line comes back along it; `cut`, a low tone (262 Hz, 200 ms), when one is cut. All
  at most 0.035 gain, under her softest other earcon (0.04).
* At most one every 400 ms (`GAP_MS`); of those due at once, cut, then value, then reached. A sound
  that could not play is dropped, not played late.
* None while she or the person speaks: a spoken turn listening, asking or speaking, her voice heard
  in her own output, or the desk's `speaking` signal.
* None while her work display is off; only `cut` while it is calm. `desk.eris.earcons` turns them off
  with the rest. Reduced motion does not.
* They come from `thread-earcons.ts`, which watches the store's threads, and play through her
  earcons in `Eris.ts`.

### Consequences

* Good, because a failure, a value or a reach is heard with the desk out of sight.
* Good, because nothing new is loud: they sit under every other sound of hers.
* Bad, because a sound dropped for the gap or for a voice is not heard at all; the threads still
  show it.
* Neutral, because they are earcons like the rest: made on the computer, no file, no network.

### Confirmation

`packages/runtime/src/eris/thread-earcons.test.ts` (which change makes which sound, the gap and the
order, the quiet while anyone speaks, off and calm, softer than every other earcon, the earcons
switch, reduced motion); `thread-reduced.test.ts` (nothing moves with reduced motion). By hand on a
Mac: `docs/qa/eris-light-threads.md`.

## Pros and Cons of the Options

### Three soft earcons on three changes

* Good, because the three are the moments that matter, and they are rare.
* Bad, because a reach and a value at the same moment sound as one.

### An earcon for every change

* Good, because nothing is missed.
* Bad, because six threads chatter, and over her voice.

### No sounds

* Good, because the desk stays as quiet as it is.
* Bad, because with reduced motion, or the desk out of sight, her work is not noticed at all.
