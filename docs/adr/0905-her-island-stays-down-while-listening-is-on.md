---
status: superseded by 0968
date: 2026-12-23
decision-makers: Team endue
---

# Her island stays down while Listening is on

Amends [ADR 0846](0846-eris-island-hangs-from-the-top-of-the-display.md) (her island at rest) and
[ADR 0872](0872-eris-is-typed-to-on-her-island.md) (typing to her there).

## Context and Problem Statement

At rest her island folds up into the menu bar's strip: she herself, a dot for each agent at work and
a small microphone while Listening is on. Whether her ear hears, and the field to type to her, show
only under the pointer. After an answer the island went up at once, and the person read it as the
voice interface having stopped. They asked for it to stay running.

## Decision Drivers

* The person sees at a glance that she listens, without moving the pointer
* Listening off leaves the strip as small as it was
* No new setting: the Listening switch already says what the person wants

## Considered Options

* While Listening is on, the island stays down at rest
* A setting to keep the island down
* A larger microphone mark in the strip

## Decision Outcome

Chosen option: "while Listening is on, the island stays down at rest", because the switch is the
person's own word that they want to talk to her, and the island down is what shows it.

* With Listening on, hearing or not, the island at rest stays down: her name, "Press for Desk",
  whether Listening hears, the work rows, and the field to type her a line in.
* With Listening off it folds up as before; the pointer brings it down.
* Her turn and the strip while she thinks or works are as before.

### Consequences

* Good, because after an answer she still shows she listens, and the field is there to type.
* Bad, because the island covers more of the menu bar while Listening is on; turning Listening off
  folds it.

## More Information

Code: `apps/eris/ui/hud.js`, `hud-rest.js` (`listensDown`). Tests:
`apps/eris/tests/hud-island-typed.test.ts`. `docs/ko/desk-structure.md` needs no change.
