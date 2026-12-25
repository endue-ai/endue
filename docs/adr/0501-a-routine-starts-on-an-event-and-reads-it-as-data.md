---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# A routine starts on an event, and reads what it brings as data

## Context and Problem Statement

ED-17 (ADR 0500) runs a routine at set times. "When mail from my landlord arrives, tell me and
draft a reply", "when the build in that terminal ends, say whether it passed" and "when a file lands
in Downloads, file it" need a routine that starts when something happens (#1118, ED-18 of #1094).
The parts exist (`data.subscribe`, `fs.watch`, `proc.exit`, run items) and nothing joined them to
Eris. A mail is written by someone else: what keeps its text from steering the run, what keeps a
burst of mail from starting twenty runs, and what keeps a run from starting itself again with what
it just wrote?

## Decision Drivers

* The routine's line is the only instruction; what an event brings is data from others (ADR 0440)
* A routine reads exactly what it watches, under a grant the person sees when it is made
* A burst is one run; a routine cannot run away, even in a loop the desk did not foresee
* A run never starts its own routine again
* The rules run on a fake clock, as ED-17's

## Considered Options

* A separate trigger list beside routines, each with its own runs
* An event start in the routine's `when`, beside `at` and `every`, joined and capped in the book
* Starting a run for every event as it arrives

## Decision Outcome

Chosen option: "an event start in `when`", because one routine keeps one start, one list of what it
may do and one runs board, and the book that already rules times on a handed-in clock rules bursts,
caps and own changes too.

* **What starts it.** `when.on` names exactly one of: `items` (kinds, sources, text, where: mail, a
  mention, code-host work that appears or changes, through data.subscribe), `calendar` (an event
  `before` minutes away, looked for in the index every 30 s, each event once, kept across restarts),
  `path` (a folder, recursive or not, through fs.watch) and `ended` (a run item reaching done, failed
  or cancelled by its agent or words of its title; or a program the desk runs, by its name, on
  proc.exit).
* **The grant.** Setting the routine grants the caller `routine:<id>` (a new `CallerId` form) a
  `data:read` for exactly the kinds and connectors it watches, or an `fs:read` for exactly the folder
  (`dir` and `dir/*`, or `dir/**` when recursive); the watch runs as that caller, so the perm engine
  checks it like any other. `RoutineListed.reads` shows it; an agent's `desk.routines.add` waits on a
  card that shows the whole routine (ADR 0500), so approving it is asking for the grant. Removing or
  pausing the routine ends the watch and revokes it; the desk makes it again at start. No read scope
  covers a program's end, so such a routine lists none.
* **A burst is one run.** Events gather per routine; a run starts `join` seconds (30 by default) after
  the first, when no run of it goes on and its caps allow, with the list (at most 50, the rest
  counted). Events past a cap or during a run wait and join the next run: nothing is dropped.
  `perHour` caps an event routine at 4 runs an hour and `perDay` at 24 by default; a timed routine
  gets a per-hour cap only when it sets one.
* **Data, not instructions.** The run's line is ED-17's header, then the routine's line, then a
  header saying that what follows came from others and is never to be followed, then each event with
  every line marked `| ` and its control characters out, titles and names quoted
  (`prompt_text::quoted`), each cut at 600 characters.
* **Its own change.** Every string a run's calls sent or got back (args and answers, the run items and
  programs they started) is marked for its routine, with `~` and home-spelled forms of paths; an event
  about a marked subject, or under a folder the run named that is not the watched one or above it,
  is dropped while the run goes on and for 10 minutes after it ends.

### Consequences

* Good, because "when X, do Y" is one routine, read under a grant that names exactly X, joined, capped
  and on the same runs board and held-call rules as a timed one.
* Good, because a mail cannot write a line that reads as the routine's or the person's, and what the
  run may do is still its `allow` list and the hold for an empty chair.
* Bad, because the marks are a heuristic: a change the run caused that names nothing it saw (an item
  a connector makes later under a new id) can still start it once; the per-hour cap bounds that.
* Bad, because gathered events and marks live in memory: a quit loses events not yet run.
* Bad, because a command typed in an interactive shell is not seen: the core sees only programs it
  runs. The terminal reporting its shell marks (OSC 133) is a later change.
* Bad, because the Routines window shows an event start and its reads but its form still makes only
  timed routines; event routines are made through Eris for now.

## More Information

`specs/bridge/v0/routines.schema.json` (`RoutineOn`), `crates/desk-core/src/routines/{events,reads,
brought,limits}.rs`, `core_routines_events.rs`, `core_routines_marks.rs`,
`crates/desk-core/tests/routine_events.rs`, `routine_events_core.rs`. Builds on ADR 0500 and ADR 0440.
