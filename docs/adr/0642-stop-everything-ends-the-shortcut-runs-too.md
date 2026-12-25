---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Stop everything ends the person's shortcut runs too, and names them

## Context and Problem Statement

[ADR 0620](0620-one-phrase-stops-everything-and-holds-routines.md) makes one phrase or shortcut
stop everything that acts for the person: Eris's turns, routine runs, the local agent runs she
started, hands-free acts and the computer. [ADR 0640](0640-the-persons-macos-shortcuts-are-commands-in-the-tier-they-pick.md)
then let Eris, agents, routines and the person's own phrases run macOS Shortcuts, each for up to
60 s, and a halt did not reach them: a scene could keep changing the room after the person said
stop. How does a halt end them, and how does the person learn which ones it ended? (#1313)

## Decision Drivers

* Every shortcut run the desk started ends, whoever asked for it
* The person hears which ones ended, as they do for routines and agents
* Nothing new starts while halted, as for routines
* Producers and readers of the halt's report that do not know shortcuts keep working

## Considered Options

* A `Stop` per run, raised by the halt, and `BrainHalted.shortcuts` (optional) naming the runs
* Kill every `shortcuts` process the desk owns, and report only a count in her line
* Leave runs alone and let the 60 s limit end them

## Decision Outcome

Chosen option: a `Stop` per run and an optional `shortcuts` list, because it ends exactly the runs
the desk started, at once, through the one place every run passes (`core_shortcuts.rs`), and names
them without changing what a halt means for anything else.

* **desk-sys.** `Shortcuts::run` takes a `Stop` (a shared flag). The macOS runner checks it each time
  it polls the `shortcuts` process and kills it, answering `cancelled`; a stop raised before the run
  starts ends it before it runs. The fake can hold a run until it is stopped.
* **Core.** Every run is kept with its name and `Stop` while it goes on. `brain.halt` raises them all
  and reports their names, once per run, in `BrainHalted.shortcuts`, left out when it ended none. A
  run asked while halted is refused with "Everything is stopped: resume first, then run the
  shortcut.", whoever asked, as `routines.run` is; after `resume` it runs. The run is kept before the
  halted check, so a halt and a run that start together never miss each other.
* **Runtime.** Her halt line adds "단축어 영화 모드" / "shortcuts: Movie night" to what stopped.
* **Spec.** `BrainHalted.shortcuts`: optional array of names, at most 50, each 1 to 200 characters.

### Consequences

* Good, because "전부 멈춰" now ends a scene that is still running, and she says which one.
* Good, because the person's own phrase, Eris, an agent and a routine are ended alike.
* Bad, because what a shortcut already did stays done; a HomeKit scene half applied stays half
  applied, as the halt's line says ("nothing already done was undone").
* Neutral: a shortcut's own steps that macOS already handed to another app (a message sent, a
  timer set) are outside the desk's reach.

## More Information

Issue #1313. Amends ADR 0620 (one more kind of run it stops) and ADR 0640 (a run can be stopped).
