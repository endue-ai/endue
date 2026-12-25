---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# Eris says what slows the Mac, force quits an app with the number on the screen, and picks the microphone

Amends [ADR 0120](0120-computer-use-lives-in-desk-computer.md) (quitting is `terminate`, never a force
quit) and extends [ADR 0660](0660-eris-picks-the-sound-output-the-input-source-and-what-plays.md) (the sound output).

## Context and Problem Statement

An audit of what a person does to a Mac from the Apple menu, the menu bar and Control Center against
`system.*` and `computer.*` left four gaps an agent could not fill: which app slows the computer down,
ending an app that hangs, which microphone the computer listens through, and how loud it hears. A quit
that an app does not answer left the person to press Option-Command-Escape themselves.

A forced quit loses what the app has not saved. Most computer acts take a yes, and a spoken yes is
anyone's voice; that is too little for one that cannot be taken back.

## Decision Drivers

* The person's work is worth more than the act: nothing ends by a yes someone else may have said
* The agent can say what is wrong before anyone ends anything
* Only public interfaces and the system's own programs, with fixed arguments (ADR 0461, ADR 0660)
* No new permission, approval kind or group, so no grant changes

## Considered Options

* `force` on `computer.apps.quit`, held as an act that deletes; the apps' use as a read of its own;
  the microphone beside the output in `system.*`
* A `computer.apps.kill` of its own, with a permission of its own
* An irreversible command held at `cmd.invoke`, as emptying the Trash is (ADR 0662)
* No forced quit: open Activity Monitor or the Force Quit window for the person

## Decision Outcome

Chosen option: the first. The act goes through the pipeline every quit goes through, so the card names
the app, the scope, the stop and the runs board hold as before, and only its cost is new.

* **A forced quit.** `computer.apps.quit` takes `force`. An agent's is an act whose risk is `delete`:
  its card says that what is not saved is lost, comes every time at every approval level (`never`
  too), offers no lasting answer, and takes the number on the screen, not a yes (ADR 0621, ADR 0896).
  Refused before anyone is asked: the desk itself, an app a Mac keeps running (the Finder), an app
  with no Dock icon, and one that is gone. An app forces none, but `endue.computer` for a pending
  `endue.computer.force-quit` that an agent or the person ran; not one that an MCP server, a routine or
  another app ran. macOS only (`NSRunningApplication.forceTerminate`).
* **What the apps use.** `computer.apps.usage` reads, under `computer:see`, the regular apps with the
  processes under each by parent, by CPU and then memory, from the system's process list. No command
  line is read. `endue.computer.busy` tells an agent.
* **The microphone.** `system.state` gains `microphones` and `inputVolume`, `system.set` gains
  `microphone` and `inputVolume`, in the sound group. Core Audio lists and picks them; the level goes
  through `osascript` (`set volume input volume`). `endue.system.microphone` and `mic-volume` change
  them with no card and a notice with Undo, as the output is, and the System page shows both.

### Consequences

* Good, because "why is my Mac slow" has an answer, and an app that hangs can be ended by asking.
* Good, because nobody else in the room can end an app with a yes.
* Bad, because a process the system itself starts for an app is not counted for it: the pages of Safari
  are launchd's children, and only a private call says whose they are.
* Bad, because some microphones have no level the system tells: the state leaves it out, the page's
  slider is off and `mic-volume` answers the Sound pane.
* Bad, because at level 0 the microphone hears no one, Eris included; the notice's Undo or the page
  brings it back.
* Left out: connecting a Bluetooth device needs a macOS permission the app does not ask for, and the
  wallpaper's current picture cannot be read back through the system's scripting, so a change would
  have no Undo.

## More Information

`crates/desk-core/src/computer/{kept,usage}.rs`, `crates/desk-sys/src/system/{mac_audio,mac_mic}.rs`,
`apps/computer/ui/apps.js`, `apps/system/ui/system.js`, `specs/bridge/v0/README.md`.
