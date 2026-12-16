---
status: accepted
date: 2026-12-16
decision-makers: Team endue
---

# The talk line lights from inside, in her state's colour

Changes how the talk line of [ADR 0729](0729-the-talk-line-stays-a-capsule-open.md) and
[ADR 0407](0407-the-talk-line-names-what-a-line-is-about.md) is marked under the pointer and open. Its key is
[ADR 0771](0771-enter-opens-the-talk-line-from-the-desk.md)'s.

## Context and Problem Statement

Under the pointer, with the keyboard on it and open, the talk line turned its whole 1px edge into the
accent (near white in the dark theme), and open it added a 1px accent outline on top. On a capsule with
a drop shadow below, the bright thin line weighed more on the rounded ends than on the long sides, and
the person found it unbalanced. While Eris listened, spoke or asked something the line showed nothing
of it. How should the line be marked in each state?

## Decision Drivers

* The rounded ends weigh what the long sides do, in every state
* One mark for "the line is in use" (pointer, keyboard, open), and her state in its colour: her gold
  while she listens or speaks, the warning while she asks the person something
* The star stays the only mark of work (the design system's rule): no colour of its own while she thinks
* Tokens only; forced colours and high contrast still show the edge

## Considered Options

* An even outer ring: the edge stays a hairline, the surface turns to hover, a soft 3px ring outside
* An even light inside: the edge melts into a light along the inside of the capsule, in the state's colour
* A light line along the flat bottom, between the rounded ends, its length and colour by state

## Decision Outcome

Chosen option: "an even light inside", which the person picked from mockups of the three across eight
states. The light is the same all round, so the ends and the sides weigh alike.

* `shell/bottom.css`: under the pointer and open the edge no longer turns to the accent, the line has no
  outline of its own, and the border and shadow move with the width.
* `shell/talk-glow.css`: `--talk-glow` (the ring colour; her gold while `.eris[data-talk]` is
  `listening` or `speaking`; the warning while it is `asking` or the line holds her waiting question,
  `data-asking`) draws, when the line is in use or she is in one of those states, a transparent edge,
  an inset 1px line of the colour and an inset glow of it, over `shadow-md`. Thinking leaves the line at
  rest. The state is read from her element with `:has()`; nothing in her code changes.
* High contrast draws the inset line at full strength; forced colours give the edge `Highlight`.

### Consequences

* Good, because the line looks the same at its ends and sides, and her listening, speaking and asking
  show where the person looks to talk to her.
* Good, because no state code changed: the line follows the attributes she already writes.
* Bad, because the inset glow lies behind the words a little; its fill stays under a sixth of the colour.
* Bad, because `.shell:has(.eris[data-talk])` restyles the line each time her phase changes; phases
  change a few times a turn.

### Confirmation

e2e `talk-glow.spec.ts` (hairline at rest; the inset light under the pointer and open, no outline; gold
while listening and speaking, the warning while asking, rest while thinking), `shell.spec.ts` and
`shell-a11y.spec.ts` snapshots and contrast in both themes.
