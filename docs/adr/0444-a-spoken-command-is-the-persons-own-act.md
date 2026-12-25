---
status: accepted
date: 2026-12-05
decision-makers: Team endue
---

# A spoken command is the person's own act, and Listening is hands-free use

## Context and Problem Statement

A person who cannot use their hands is to run the whole Mac by voice (#971). ADR 0442 reads a heard
line without a model; desk-computer acts (ADR 0120). ADR 0123 holds every act of an agent on an
approval card, which a person without hands cannot answer per step. Whose act is a spoken command,
what does it wait for, how does a line reach the session, and what does "stop" do?

## Decision Drivers

* A person without hands must never need a click: to act, to approve, to stop or to go on
* Nothing an agent does gets easier: ADR 0123's cards stand for Eris and every other agent
* A voice from a video, a call or a page must not send, pay, delete or approve
* The person sees the result, not the steps
* Testable with the fake computer; no test posts real input or runs a system command

## Considered Options

* Spoken commands as Eris's acts, each on a card answered by voice
* Spoken commands as the person's own acts, through the runtime, tiered by desk-spoken's table
* A separate helper app that holds the permissions and listens by itself

## Decision Outcome

Chosen option: "the person's own acts, through the runtime", because a command the person says is
what a key they press is, and ADR 0123 already treats an act that is not an agent's as its caller's.

* **voice.hear** (`specs/bridge/v0/voice.schema.json`). The runtime hands each heard line over and
  no other caller may. The core keeps a desk-handsfree session per language with a `Control` of
  its own, whose guard allows: no card. The answer is `quiet`, `shown` with one line and a mark,
  or `eris` with the words for a turn, which then runs as any typed line does, cards included.
* **What still waits.** desk-spoken's tiers: restart, log out and quitting take a spoken yes;
  sending, paying, publishing and deleting, by verb or by the title of the control pressed, take
  the two-digit number shown, which changes each time. The answer is read by the session and
  reaches no model.
* **Stop.** "Stop" ends the session's acts at once and raises the desk's stop flag, so agents
  stop too. The person's next command runs; their next line for Eris lowers the desk's flag,
  because they cannot press Resume.
* **Listening.** The rail's Listening switch is hands-free use where the desk can act on the
  computer. While it is on, Eris's ear opens again after every line; words that stood for 350 ms
  are tried as a command before the line ends; silence says nothing. Her ear is closed while she
  speaks, so she does not hear herself.
* **System acts** (sound, appearance, the lock, a screenshot, restart, log out) are fixed commands
  of macOS's own tools by full path, never text built from what was heard. Brightness and Do Not
  Disturb have none and go to Eris.

### Consequences

* Good, because every common act is one spoken line with no click, and an agent gained nothing.
* Good, because the dangerous acts need a number only the screen shows.
* Bad, because while Listening is on, a voice in the room can scroll, switch apps, type or close
  a window. The switch is off by default, shows in the rail, and "stop" always works.
* Bad, because any line for Eris resumes computer use after a stop; her acts still wait on cards.
* Bad, because each line is its own capture: about a second of silence ends it, and the
  recogniser starts again. One long capture needs the measurements this change could not make.
* Bad, because numbers and the grid are sent to the runtime (`voice.numbers`) but nothing draws
  them over other apps yet; pressing by name works without them.
* Bad, because the first desk start asks macOS for Automation of System Events when dark mode,
  restart or log out is first said.

## More Information

Issue #971. `crates/desk-handsfree`, `crates/desk-core/src/core_voice.rs`,
`packages/runtime/src/eris/talk.ts`. Not here: the overlay that draws numbers, a wake word, one
long capture, connectors' API paths, Eris making apps, and narrowing ADR 0123 for Eris's own acts.
