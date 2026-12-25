---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# A short line runs without the brain through one catalogue, and the person's line is the only one offered

## Context and Problem Statement

ADR 0462 sets the path a line for Eris takes: the grammar, rules, endue AI's decision model, then
the brain. It leaves open where the steps run in the desk, how a grammar command becomes an agent
command, which lines may skip the brain at all, where the thresholds live while the relay is not
served, and what the person sees of a line that never reached a brain. Issue #1132 (ED-29) builds it.

## Decision Drivers

* A command that runs without the brain is the same command, args and tier an agent's call has
* No line runs a command that the person did not type or say themselves
* The person sees one kind of turn, whichever step took the line
* Nothing changes while endue AI does not serve the relay

## Considered Options

* Run the steps in the runtime before brain.say
* Run the steps in the core, inside the turn brain.say starts
* A bridge method of its own for short lines

## Decision Outcome

Chosen: the core, inside the turn, because brain.say's answer, its turn id and its events stay as
they are, and the bridge is unchanged.

* **Which lines.** brain.say offers its turn the line only when the caller is the person (the
  runtime or the built-in Eris app), the conversation was not resumed with a summary first, and
  nothing was attached. Every other line, and every agent's, reaches the brain as before.
* **One catalogue.** `crates/desk-intent/catalogue.json` is the only list of what a short line may
  run. Step one maps a desk-spoken command to a row: sound up, down and off, dark and light, lock,
  Do Not Disturb, opening or switching to a running app, and a window to a half or the full screen.
  A grammar command without a row (brighter, a screenshot, a restart) goes on down the steps. A pick
  of the decision model names a row too. Either way the row's command and filled args run.
* **As the person.** The row's command runs as the runtime's own `cmd.invoke` (caller `desk`), the
  way a key the person presses runs one, so what it waits for is that command's own. No model
  decides an approval.
* **What the person sees.** The turn says `started`, the command's `tool` and `tool-result`, the
  row's line in the line's language (`said`) as `delta`, then `completed`; a command that fails ends
  the turn with `error`, as a turn of the brain would. The conversations list keeps it as any turn.
* **Thresholds.** `crates/desk-intent/thresholds.json` holds a scored set per language, `null` until
  one is scored. A null language never calls the relay, so today every line that the grammar does
  not take reaches the brain with no added wait. desk-platform's `score_decisions` example, run by a
  signed-in person against the relay, prints the thresholds to commit.
* **The wait.** The relay may take 1.2 s; a later answer, an undecided one or a failure goes to the
  brain. An answer of `notice` stops the desk asking until it restarts.
* **The log.** Why a line reached the brain is logged at debug, channel `brain`, without the line.

### Consequences

* Good, because "sound off" typed to Eris no longer waits for a model, signed in or not.
* Good, because a new command joins by a row and examples, checked against its app's schema.
* Bad, because a line that the grammar does not take waits up to 1.2 s for the relay once a
  language is scored.
* Bad, because the grammar sees only running apps, so "open Safari" while Safari is closed goes on
  down the steps.
* Bad, because a turn that ran without the brain is not in the brain's own session: a follow-up such
  as "a bit more" reaches a brain that did not see it.

## More Information

Issue #1132 (ED-29), epic #1094. Builds on ADR 0462 (the path), ADR 0442 and ADR 0444 (the grammar,
a spoken line is the person's act), ADR 0470 and ADR 0471 (the commands a row names). Offering to
keep a phrase a turn resolved is left for later; hands-free keeps its own grammar session.

Since ADR 0876, a spoken line with a word the recogniser was unsure of runs none of these steps:
the brain gets it, with the unsure words, and asks first.
