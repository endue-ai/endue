---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# The menu bar and keyboard controls that stay without an agent command, and why

## Context and Problem Statement

ED-30 (#1324 of #1094) asks that every control a person reaches from the menu bar, Control Center or
the keyboard has an agent command, or a recorded reason why not. ADR 0660 gave commands to the
output device, the input source and the media keys and panes to what the system has no way for.
Some controls remain. Each needs a reason, and the question of why an agent should not simply press
the system's chord through `computer.input.keys` needs an answer too.

## Decision Drivers

* Only public interfaces and the system's own programs (ADR 0461, ADR 0471)
* The desk is the person's screen (ADR 0205): what arranges windows on it is the desk's, not the
  system's
* Eris's own senses replace the system's where she has them (ADR 0406, ADR 0492)
* What belongs to the person's own access to the computer stays the person's

## Considered Options

* A command for every control, through private interfaces or the system's chords
* A command where a public way exists and the reason is the desk's own; a recorded reason for the rest

## Decision Outcome

Chosen option: a recorded reason for each control that stays without a command.

| Control | Why it has no command |
| --- | --- |
| AirDrop | It sends files to other people's devices: an act that reaches other people (#716 tier 3) with no public interface to say to whom; the person picks the receiver in the share sheet. |
| Stage Manager | It arranges the system's windows; the desk's windows, tabs and desktops are arranged by the desk's own window manager (`desk.windows.*`, ADR 0269, ADR 0294). Its switch has no public interface. |
| Mission Control, Spaces, App Exposé, Show Desktop | The same: overviews of the system's windows. The desk's own desktops are Eris's to switch and arrange (`desk.shell.desktop-*`). None has a public interface; the system's chords are the person's (below). |
| Screen Mirroring | It sends the screen to another device, which reaches another person's display (tier 3), and has no public interface. The Displays pane is the way. |
| Notification Center | The system's notifications are other apps'. The desk's own notifications are Eris's to read and clear (`desk.notify.*`); the system's panel has no public interface. |
| Dictation | Eris's own hearing replaces it: on-device recognition in every language the desk speaks (ADR 0406, ADR 0492). Turning on the system's would hand the microphone to a second listener. |
| Zoom and VoiceOver | The person's own access to the computer. An agent that turns the screen reader or the magnifier on or off could leave the person unable to use the computer; they stay in the Accessibility pane. |
| Time Machine | A backup's schedule and disk are the person's decision, and `tmutil` changes them only as an administrator. The pane is the way. |

**Why `computer.input.keys` is not the route for system chords.** `computer.input.keys` presses
chords into the frontmost app under `computer:control` for that app (ADR 0120). A system chord
(Mission Control's `ctrl+up`, the input source's `ctrl+space`, Spotlight's `cmd+space`) acts outside
that app, so the grant would not describe what it does. The chords are also the person's: they
change them in the Keyboard pane, turn them off, or give them to another app, so the same chord does
different things on different computers and the agent cannot tell what happened. A control with a
command uses its public interface; one without stays the person's, with the reason above.

### Consequences

* Good, because the person and Eris see the same list of what she can do, and each gap says why.
* Good, because no agent reaches other people or the person's own access through a side door.
* Bad, because "show the desktop" or "turn on AirDrop" said to Eris answers with a pane or a
  reason, not the act.

### Confirmation

The table is reviewed with each audit of #1094. A new public interface for any row, or a change in
what the desk owns, reopens it with a new ADR.
