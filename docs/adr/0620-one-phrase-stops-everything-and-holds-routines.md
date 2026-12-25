---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# One phrase stops everything, and routine starts wait until resume

## Context and Problem Statement

"멈춰" stops only what acts on the computer (ADR 0444): the hands-free session raises the computer
stop, and Eris's turn, her delegated tasks, routines and the agent runs she started go on. A person
who sees something going wrong wants one word that stops all of it, from any app, also when no
brain answers (#1280, JV-10 of #1289). What does it stop, where does it live, and what happens after?

## Decision Drivers

* One word, typed or said, and one key, and the same stop whichever is used
* Works with the brain unreachable and with the desk's page busy
* Nothing is undone silently: she says what stopped, and what already ran stays
* What runs by itself does not start again behind the person's back

## Considered Options

* The runtime calls brain.stop, routines.stop, agents.stop and computer.stop one by one
* One halt in the core (`brain.halt`), which the runtime, a spoken line and the shell's key all reach

## Decision Outcome

Chosen option: "one halt in the core", because the shortcut and a spoken line reach the core first,
the core holds every turn, run and routine, and a page that is busy or reloading cannot be relied on
to stop them.

* **Words.** desk-spoken has `StopAll` ("전부 멈춰", "다 멈춰", "stop everything", and so in the six
  languages) and `ResumeAll` ("재개해", "계속해", "resume"). They are heard in every mode "stop" is;
  in a call they need her name, as every line does. A partial "stop" still runs at once; when its
  final words say "stop everything", `StopAll` runs too. "다시 시작" stays the computer's restart.
* **What stops.** `Core::halt`: every routine run ends `stopped`, every other turn in flight ends
  `stopped` with the local agent runs it started, every other local agent run whose caller is
  `agent:eris` stops, each hands-free session's stop flag is raised and the computer stop with it.
  Runs of programs the person started stay. The runtime hears `brain.halted` and ends her voice,
  stops every delegated task queued or running on this desk, says one line of what stopped and that
  nothing was undone, and posts a notice with Resume. A task given to endue AI goes on there, and
  she says so.
* **Held, not dropped.** While halted the routine book is not ticked for times and bursts, and
  `routines.run` is refused. On resume a time that passed meanwhile follows the routine's `missed`,
  as if the computer had slept. The halt lives in memory: a restart ends it.
* **Who.** `brain.halt` (with `resume`) is the runtime's alone, like `routines.*`. The shell holds
  `endue.eris.stop-all-shortcut` (`Control+Alt+Escape`, ⌃⌥⎋) whenever the desk runs and calls the
  core directly. A typed line goes to `desk.eris.stop-all` before any brain hears it.

### Consequences

* Good, because one word stops every kind of work the desk does for the person, with or without a
  brain, and the person hears exactly what stopped.
* Good, because routines do not start again until the person says so, and the time they missed is
  handled as the routine already asks.
* Bad, because a task given to an endue AI agent cannot be stopped from the desk; she can only say
  that it goes on there.
* Bad, because the halt is not kept across a restart: a desk that starts again runs its routines.
* Bad, because ⌃⌥⎋ may be taken by another app; the desk says so and the spoken and typed words and
  Search Desk still work.

## More Information

`crates/desk-core/src/core_halt.rs`, `crates/desk-spoken/src/route.rs`,
`crates/desk-handsfree/src/session/halt.rs`, `packages/runtime/src/eris/halt.ts`,
`desktop/desk/shell/src/halt_key.rs`; `specs/bridge/v0/brain.schema.json` (`brain.halt`,
`brain.halted`). Amends ADR 0444 (what "stop" stops stays the same) and ADR 0500 (routine starts
wait while halted).
