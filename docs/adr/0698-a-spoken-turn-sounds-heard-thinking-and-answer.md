---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# A spoken turn sounds heard, thinking and answer

## Context and Problem Statement

Her earcons (ADR 0602) say that her ear opened and how a command ended, but a spoken turn that
goes to the brain is silent from the person's last word to her first: they cannot tell whether
she heard them, whether she is still working, or when her answer is about to start, unless they
look at her. Which sounds mark those moments, and how do they stay out of the way of the voices?

## Decision Drivers

* Heard without a look, as ADR 0602's earcons are
* Never over the person's voice or hers: short, and softer than the other earcons
* No sound for an answer that comes at once beyond the two that frame it
* No change to the turn itself (`talk.ts`), which other work changes

## Considered Options

* A looping thinking sound from the end of the line until she speaks
* Three earcons read from the turn's phase each frame

## Decision Outcome

Chosen option: "three earcons read from the turn's phase", because the phase already says each
moment, and reading it in the frame loop keeps the turn untouched and testable frame by frame.

* heard, two falling tones (1175 Hz then 880 Hz, gain 0.09), when listening turns into thinking
  after the person said words; a line with no words makes none.
* thinking, one round low tone (523 Hz, 180 ms, gain 0.04), first 800 ms into thinking and every
  1.4 s after, until she answers; an answer within 800 ms has none.
* answer, two rising tones a fifth apart (880 Hz then 1319 Hz, gain 0.08), once, as thinking turns
  into speaking. A line said with no thinking before it (a refusal) has none. (Since then: it waits
  for her answer to show, as her voice begins its first sentence or a slow one shows, so it no
  longer runs ahead of a voice still being made; `Eris.ts` tells it through the turn's `line`.)
* All under 250 ms and below ADR 0602's `QUIET`; `desk.eris.earcons` turns them off with the rest.
* `turn-earcons.ts` holds the rule; `Eris.ts` feeds it the phase and the words heard so far.

### Consequences

* Good, because the person hears that she heard them, that she is still at it, and that her answer
  begins, with another app in front.
* Bad, because the answer earcon plays as her voice is handed the line; a voice that starts at
  once may begin over its last tone.
* Bad, because her ack (ADR 0611) can sound together with a thinking pulse.

## More Information

Builds on ADR 0602 (earcons) and ADR 0611 (her answer, streamed, and her ack).
