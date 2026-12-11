---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# A typed line to Eris takes the ladder a spoken line takes, and the tier table decides her card

## Context and Problem Statement

A spoken "next song" goes down Music's connector ladder at once (ADR 0442, ADR 0444). The same words
typed to Eris made her look at the screen, read the tree and press keys she worked out, one model
call and one card at a time. The connectors were reached only through `voice.hear`, which only the
runtime may call. ADR 0442 left open how its tiers narrow ADR 0123's "every act of an agent waits"
once the core applies them to Eris. Eris's desktop epic (#1094, ED-08, #1102) asks that a typed line
take the spoken path. How is the ladder offered to an agent, and what does each tier ask of the
person?

## Decision Drivers

* One ladder and one table, so a spoken and a typed line behave and learn alike (ADR 0443)
* What sends, pays or destroys never runs on an agent's word alone
* An act reaches only the app the person approved, while it runs as well as before
* A new app is a file of data, from the desk or from an app the person installs

## Considered Options

* Eris keeps working each app out from its tree with `look`, `click` and `keys`
* An agent command that hands her line to `voice.hear`, as if it had been spoken
* Two bridge methods over the connectors: `computer.verbs` reads, `computer.do` runs one verb

## Decision Outcome

Chosen: `computer.verbs` and `computer.do`, offered to Eris as `endue.computer.verbs` and
`endue.computer.do`.

* **The ladder.** `computer.do` resolves the verb in the app's connector (or the general ladder) and
  climbs it with desk-handsfree's `climb`, the kind of path that did best there first, each try
  scored in the same lessons a spoken line scores in. An app named and running but not in front is
  brought forward first; one not running is `not_found`. When no path works the answer is
  `done: false`, and Eris goes on with look and click.
* **The tier decides the card.** For an agent, `now` passes without a card when the app has an
  allowance for the conversation (ADR 0375) and otherwise shows the act's usual card; `confirm` and
  `code` show a card at every call (`perm.approval` action `computer.do`) that offers only once or
  deny, never the task or app answer, and whose preview names what the verb is about (the words
  to send). As for quit, an approval level the person set to never ask is still obeyed (ADR 0464).
  Hands-free keeps its spoken tiers; voice is the person's own act (ADR 0444).
* **Only the approved app.** The ladder climbs with a control of its own under the desk's one stop
  flag, whose guard lets keys and typing through only while the approved app is in front, and an
  element only when it is that app's. No agent's verb reaches the desk's own windows.
* **Connectors from apps.** `contributes.computerVerbs` holds connectors in the shape of the
  built-in YAML files. The apps on the desk bring them, a pack through the apps it brings, and one
  for an app a built-in connector covers replaces it. A verb the shared table does not know waits
  at least for a yes, whatever an app's file says. Hands-free reads the same set.

### Consequences

* Good, because "next song" typed costs one tool call and no screenshot, and what one way of asking
  learns, the other uses.
* Good, because the card for sending shows every time with what is sent, and a confirm or code verb
  cannot be covered by an earlier answer.
* Bad, because a verb's tier is only as right as the table and the connector file: an app's file
  that calls a sending verb by a name the table knows as harmless, or marks its own verb `code` too
  rarely, is trusted as far as the table lets it.
* Bad, because a verb that confirms asks at every call, even after the person allowed the app.

## More Information

Issue #1102. Amends ADR 0123 (every act of an agent waits) for verbs, as ADR 0442 foresaw. Not
here: new connectors, calling an app's own interface (api paths are still skipped), and a line that
runs its command without a turn of the brain (#1132, ED-29).
