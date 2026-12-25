---
status: accepted
date: 2026-12-09
decision-makers: Team endue
---

Amends ADR 0221 and ADR 0253 (the account bar stayed while a window fills the app).

# Nothing of the desk's covers a filled window

## Context and Problem Statement

With a window maximized every part of the desk's chrome slides out of the app but one: the account
bar at the bottom left (ADR 0221, ADR 0253). It is 52 by 92 px and lies over the window's content:
Eris's input line, Docker Studio's Settings and Clean up, the key hints of Git and Docker, Local
models' rail. A press there is the desk's, so the window's own controls under it cannot be reached.

The person decided: nothing may cover a filled window's content. How do the account and what else
the bar holds stay within reach?

## Decision Drivers

* A filled window's content is all in sight and takes every press
* The way back is the one the other parts have: the app's edge, with no key to remember
* The keyboard reaches all of it without the pointer
* The person still sees that an app has the microphone (ADR 0245)

## Considered Options

* The account bar goes past the left edge with the agent bar
* The account bar stays, and a filled window ends above it or beside it
* The account bar shrinks to a small mark in the corner

## Decision Outcome

Chosen option: "the account bar goes past the left edge with the agent bar", because it is the only
one that leaves the content alone, and it adds no rule of its own.

* **Where it goes** (`packages/runtime/src/shell/away.ts`): past the left edge, as the agent bar.
* **Coming back**: as ADR 0221 says for every part: the pointer at the left edge or on the bar, the
  keyboard's focus on it, and its menu or the inbox open.
* **The corner**: the pointer within 10 px of the bottom edge and 100 px of the left one is at the
  left edge too, so going down to where the bar was finds it. The page and the compositor
  (`compositor_window/edges.rs`) hold the same two numbers.
* **The keyboard**: `desk.account.open`, `desk.inbox.open`, `desk.settings.open` and
  `endue.launcher.open` are in the palette already. The drawer had no command: `desk.drawer.open`
  opens and closes its panel, and puts the focus in it.
* **The microphone**: while an app captures, the account bar alone stays in sight. It is the only
  sign of the desk's left then, and the way to stop it. The runtime's own capture is Eris listening,
  and she is in sight herself.
* **What still lies over a filled window**: the status line and its notices with the bell, at the
  top centre on the title bar's line (ADR 0221); Eris at work and the open talk line (ADR 0221);
  windows the person floats or pins (ADR 0219); what is open for a moment, such as a menu, a dialog
  or the drop zone; safe mode's badge; a bar an app puts on the bottom edge.

### Consequences

* Good, because a maximized window's content is clear to all four corners
* Good, because one rule holds for every part: past its edge, and back at that edge
* Bad, because the inbox's dot on the avatar is out of sight while a window fills the app; a notice
  still shows at the top
* Bad, because a pointer in the bottom-left corner brings the left bars in over the window for as long
  as it stays there
* Bad, because what opened from the avatar, such as Settings, has no avatar to give the focus back to
  once the bar has gone; the focus is left to the page

### Confirmation

`packages/runtime/src/shell/away.test.ts`, `Drawer.test.ts`, the tests in
`compositor_window/edges.rs`, and `packages/runtime/e2e/shell-away.spec.ts`, which looks at what lies
over a filled window at every eighth pixel.

## Pros and Cons of the Options

### A filled window ends above the bar or beside it

* Good, because the bar is always in sight
* Bad, because a maximized window no longer has the whole app (ADR 0132)

### The bar shrinks to a small mark

* Good, because the way back is in sight
* Bad, because the mark covers the same corner, where an input line or a key hint starts
