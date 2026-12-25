---
status: accepted
date: 2026-12-22
decision-makers: Team endue
---

# Eris can be kept to one window, reaches more of the Mac by name, and is checked on a real screen

Extends [ADR 0475](0475-a-typed-line-takes-the-spoken-ladder.md) (verbs and connectors) and
[ADR 0470](0470-eris-changes-the-computer-in-the-tier-of-what-she-does.md) (system operations).

## Context and Problem Statement

Eris saw every window or none. Only thirteen apps had verbs of their own. A spoken line could click and scroll,
and its number grid covered the main display. Nothing could take a part of the screen or record it. Night Shift,
True Tone and the like have no public way in. And all of this was tested on a fake computer: nothing said whether a
click lands on a real screen, how often she succeeds in a real app, what is broken when she cannot act, or how
long an act takes. How does she reach more without seeing more than the person wants, and how does anyone know that
it works?

## Decision Drivers

* The person can narrow what she sees to one thing, and a window that closes must not open the rest again.
* What the desk cannot do itself is done with something the person already has, and never claimed.
* Success is what reached the app, not what was sent or said.
* A test never sends input to anyone's own window.

## Considered Options

* For reach: menus by name, more connectors, the person's own shortcuts (chosen); private system interfaces.
* For checks: a practice window that writes down what reached it (chosen); tests on real apps; the fake alone.

## Decision Outcome

* **One window.** On the Computer page the person keeps every agent to one window (`computer.only`). From then on
  a picture, a tree, a page and an act go there or nowhere, app scripts do not run, and what a line tells of the
  front app is that window. Its menus and sheets belong to it. Once it closes nothing is reached until they choose
  again. Only that page sets it, and a window of an app kept out, or of the desk, is refused.
* **By name.** `menu` presses a menu item by the names down to it, in any app. Connectors are added for KakaoTalk,
  Notion, Teams, VS Code and Office. Open tabs are listed in Safari, Chromium's browsers and Arc.
* **Said.** Double and right clicks, drags, grabbing and letting go, by number, by name or on a grid over every
  display. A number stays with the control it was drawn on: when another stands there by the time it is said, or by
  the time the person says yes, nothing is pressed.
* **A part of the screen** is copied or saved, or recorded for 1 to 15 seconds, on macOS. A recording asks on a card,
  unless the person's own line asked for one: a line that asks for a picture, or says not to record, did not.
* **The person's own shortcuts stand in** (`control`, `does`) for what macOS lets no app set. Eris runs one in its
  own tier and says what ran, never that the setting changed; with none she names the pane to open.
* **A check** (`computer.check`, one button): the permissions, a picture of each display, the windows, another app's
  controls, typing into the page's own field, the pointer. Beside it, how long each kind of act took and how acts
  went in each app since the desk started.
* **A practice window** is a program of its own that writes down what reached it, with a see-through window like the
  desk's marks over it. The driver, the core and Eris's tools are run against it: on Linux on a display nobody
  sees, with every change; on a Mac when asked, in its own windows alone. Ten tasks there measure a brain in three
  numbers told apart: done, wrong acts, needless stops.

### Consequences

* Good, because "look only at this" is a rule of the core's, which no tool and no app of the desk's gets round.
* Good, because each release can say what a click does on a real screen, and the practice window has found faults
  the fake could not (a release that moved the pointer again; a look that failed whole without accessibility).
* Bad, because while kept to a window Eris cannot use app scripts, so music or a calendar by name does not work.
* Bad, because connectors press an app's shortcuts, which its makers may change.
* Bad, because the counts by app say that something changed, not that it was the right thing.
* Neutral: the text the desk remembers of the screen (ADR 0852) is not narrowed by the one window. It is the
  person's own record, and no agent reads it live.

### Confirmation

`crates/desk-core/tests/computer/{only,reading,went}.rs`, `crates/desk-core/tests/shortcuts_stand_in.rs`,
`crates/desk-core/tests/system_capture.rs`, `crates/desk-spoken/tests/`, `apps/computer/tests/{only,check,times,tally,menu}.test.ts`;
`just practice`, `just eval-computer <brain>` (`docs/qa/eris-errands.md`), `docs/qa/computer-latency.md`. On a Mac the
practice window, the recording, the connectors' shortcuts and the shortcuts' actions have not been tried yet, and no
brain has been measured on the ten tasks.

## Pros and Cons of the Options

### Private system interfaces

* Good, because Night Shift and keyboard brightness could be set directly.
* Bad, because they change without notice, and a system update breaks what stands on them.

### Tests on real apps

* Good, because they are what people use.
* Bad, because they differ by version, language and account, and a stray press there is real.

## More Information

#1094. Night Shift and True Tone are Shortcuts actions since macOS 13.3, and Low Power Mode has one; actions for
Bluetooth, a Focus and the keyboard's light were not confirmed, so the desk links only the settings there. The
benchmark's wrong action and false pause are opensky's words (MIT, `docs/desktop-benchmarks.md`).
