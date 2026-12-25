---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# Listening keeps her island down through her turn

Amends [ADR 0873](0873-her-island-stays-in-the-strip-while-she-thinks-and-comes-down-as-one-shape.md)
(the strip while she thinks) and [ADR 0905](0905-her-island-stays-down-while-listening-is-on.md)
(down at rest while Listening is on).
Amended by [ADR 0968](0968-her-island-rests-folded-listening-on-or-off.md): at rest the island is folded, so
her turn comes down once and folds when it is over.

## Context and Problem Statement

With Listening on, her island stays down at rest. Each line the person said came down as
"listening", went up into the menu bar's strip while she thought, and came down again with her
answer or with rest. Every spoken line flickered the island up and back, and a line heard and
dropped (a cough, a word to someone else) did it too.

## Decision Drivers

* The island keeps one shape for as long as the person talks to her
* Listening off keeps the strip while she thinks, as ADR 0873 has it
* What decides it is the same switch ADR 0905 reads, said with every view

## Considered Options

* While Listening is on, every view stays down, her turn's too
* Holding the strip back a moment before going up
* Never going up into the strip

## Decision Outcome

Chosen option: "while Listening is on, every view stays down", because a delay would only move the
flicker, and with Listening off the strip still saves the room it was made for.

* Every view of the island carries her ear (`hearing`, `deaf` or `off`), her turn's too.
* While it is `hearing` or `deaf` the island stays down from rest through listening, thinking,
  speaking and her answer, and says what it heard while she thinks. The pointer changes nothing.
* With Listening off her turn goes up into the strip while she thinks, as before.

### Consequences

* Good, because talking to her no longer flickers the island.
* Bad, because while Listening is on the island takes the room under the strip for the whole turn.

## More Information

Code: `apps/eris/ui/hud.js`, `hud-rest.js`; `packages/runtime/src/eris/island.ts`. Tests:
`apps/eris/tests/hud-island-listen.test.ts`, `eris/hud-answers.test.ts`.
