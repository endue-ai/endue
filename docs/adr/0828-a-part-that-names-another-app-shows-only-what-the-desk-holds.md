---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# A part that names another app shows only what the desk holds

## Context and Problem Statement

The desk's own parts name other apps by id: a switch for Traffic's notices, an action that runs
Ports' stop, Eris opening an app for the person. When that app is not on the desk, some of them
still point at it. `desk.apps.open` for an id the desk does not hold handed it to the launcher,
which answered "No launchable app endue.docker", words meant for an app that failed to launch.
Settings › Eris voice › Speaking first drew a Traffic switch that changed nothing without Traffic.
One rule is needed for every such place, and one seam for the later change that offers to get
the app.

## Decision Drivers

* Words that say what is true: missing is not broken, turned off or windowless.
* No spec change: the codes of a command stay `failed`, `cancelled` and `unknown_command`.
* Only the runtime can tell absent from turned off: `app.list` needs `app:manage`.

## Considered Options

* Leave each place to word it, and let the launcher's words stand.
* A new error code for an app that is not installed.
* One rule in three parts, and one runtime helper for the open.

## Decision Outcome

Chosen option: "one rule in three parts, and one runtime helper", because it changes no contract
and keeps every caller's handling as it is.

1. A control that runs another app's command is drawn only while the desk lists that command
   (`cmd.list` for the ids, as Traffic's actions do; in the runtime the command list or the app
   list). Speaking first draws Traffic's switch only while `endue.traffic` is installed, as the
   page opens; the setting keeps its value.
2. A read or a run that fails `unknown_command` leaves that part out and says so in the caller's
   own words. An app cannot tell absent from off, so its words fit both.
3. Opening an app the desk does not hold says that it is not installed. `desk.apps.open` answers
   `failed` with "<id> is not installed" from `notInstalled(id)` in
   `packages/runtime/src/apps-absent.ts`, before it launches, turns on or asks for anything. An
   installed app that failed, is turned off or has no window keeps its own path.

`notInstalled` is the one place that says so on open, and the place where a later change offers
to get the app.

### Consequences

* Good, because Eris, agents and scripts read words that name the real cause.
* Good, because a later offer to get the app changes one function, not every caller.
* Bad, because the words name the id, not a name: the runtime does not know the name of an app it
  does not hold.
* Bad, because Speaking first does not follow `app.changed` while it is open; the switch shows
  the next time the page opens.

## More Information

Issue #1759. Traffic's actions (`apps/traffic/ui/actions.js`) are the precedent for part 1.
