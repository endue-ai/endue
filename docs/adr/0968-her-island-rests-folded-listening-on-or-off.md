---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Her island rests folded, Listening on or off

Supersedes [ADR 0905](0905-her-island-stays-down-while-listening-is-on.md) (down at rest while Listening
is on). Amends [ADR 0918](0918-listening-keeps-her-island-down-through-her-turn.md) (her turn began from
an island already down) and [ADR 0872](0872-eris-is-typed-to-on-her-island.md) (a field under the
pointer).

## Context and Problem Statement

ADR 0905 kept the island down at rest while Listening is on, so that a person saw that she still
listens after an answer. Listening is on all day, so the island stood open at the top of the display all
day, over the menu bar and the window under it, with an empty field and a sentence that never changes.
People asked for the opposite: folded at the top by default, down when it is needed, and no field when
only the pointer brings it. How does she show that she listens without taking the room?

## Decision Drivers

* By default the island takes no more than the menu bar's strip
* It is down whenever there is something to read, answer or hear
* A glance still says that she listens, which ADR 0905 was written for
* Her turn keeps one shape (ADR 0918), and a line to her stays one key away

## Considered Options

* Folded at rest; down for her turn, a question, the pointer and the keys
* Down at rest for some seconds after each turn, then folded
* A setting that keeps it down
* Her whole turn in the strip as well

## Decision Outcome

Chosen option: "folded at rest", because the follow-up window (ADR 0601) already keeps the island down
for as long as she hears the next line without her name, which is the moment ADR 0905 was about. More
seconds would say nothing more, a setting would leave the wrong default, and her answer needs the room.

* **At rest** it is the strip: she herself, the dots, what goes on, and a small microphone while Listening
  is on, gold while she hears and in the warning colour while no microphone is open.
* **Her turn** with Listening on comes down once, when she hears the person, keeps one shape while she
  thinks and answers, stays through the follow-up window and folds. With Listening off she thinks in the
  strip (ADR 0873).
* **By itself** it also comes down for a question that takes a press or a choice (ADR 0920, ADR 0951,
  ADR 0966), and for timers, subtitles and marks that stay, as before.
* **Under the pointer** it says what goes on and whether Listening hears, in one row with two buttons:
  Type, which carries the shortcut's keys, and Listening's. There is no field. Type, the shortcut and the
  tray's Talk to Eris bring the field out with the keys in it; it stays until the island goes back up, and
  what was not sent is there the next time. Under her answer to a line typed there the field stands by
  itself, for the next one.

### Consequences

* Good, because the top of the display is the person's until there is something for them.
* Good, because an empty field no longer looks like something to fill in.
* Bad, because typing with the pointer alone takes one press more.
* Bad, because at rest only a small mark says that she listens.

## More Information

Code: `apps/eris/ui/hud-rest.js` (`listensDown`), `hud-field.js`, `hud.js`, `hud-rest.css`. Tests:
`apps/eris/tests/hud-island-folded.test.ts`, `hud-island-listen.test.ts`,
`packages/runtime/e2e/hud-folded.spec.ts`. `docs/ko/desk-structure.md` needs no change.
