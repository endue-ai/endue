---
status: accepted
date: 2026-12-09
decision-makers: Team endue
---

# A start opens what was open

Amends ADR 0070 and ADR 0189 (which windows start asleep), and ADR 0212 and ADR 0270 (an app's later windows
now come back). Keeps ADR 0046 (an autoload app is off until a file needs it) and ADR 0061 (safe mode).

## Context and Problem Statement

The first start of a new desk opens 19 app windows: the Default profile turns nothing off, and a start with
no saved session mounts every app that is on. It costs 2,383 MB where the desk with none costs 736 MB, and
2.2 s to the ready line, with 30 apps mounting at once. Most of the windows lie under others, three exactly
so. A start with a saved session already left closed what was closed, but a window the person had moved
before closing it came back, because the layout still placed it. The person decided: a start opens what was
open before. What decides it, and what about the apps that do not open?

## Decision Drivers

* A start shows what the person left, and costs what that costs
* An app with no window is as good as one closed today: its commands, keys, openers and agent tools work,
  and opening it is one use away
* One rule in one place: no manifest changes, and no new field in one

## Considered Options

* The rule that says which apps start asleep (`startsAsleep`) takes the saved session as the whole answer
* The apps say in their manifest whether they open at a first start
* The Default profile names the windows it opens

## Decision Outcome

Chosen option: "`startsAsleep` takes the saved session as the whole answer", because it is one rule, and the
start of a desk with a session went by it already.

* **A start.** An app whose surface is a window, and which the saved session does not show, starts asleep:
  its commands, keys and palette entries are there, its page is not. With no session to put back (a first
  start, `desk.session` off, `desk.session.restore` off, a record that does not read) that is every such
  app. One that was installed or turned on since the quit is not in the session either.
* **What still starts.** Overlays, the bottom bar and the apps `desk.roles` names are parts of the desk, not
  windows. The first run is an overlay and Eris is drawn by the shell, so a first start needs no window.
  Safe mode goes by nothing and stays as it was.
* **An app's later windows** (ADR 0212) start as its first does: open when the session shows them, asleep when
  they are in the drawer. Each keeps its key, so it takes the slot, the place or the tab it had, and the next
  new window takes a higher number. An app that was open in its second window alone comes back so. The session
  says which window each file was in; a window of a per-file opener goes if its file no longer opens.
* **Closed stays closed.** The shell keeps in its part of the session the apps it saw close while a layout
  still placed them (`closed`), and after a restored session nothing wakes because it is placed. Opening the
  app takes it off the list.
* **Profiles.** A switch to a profile that places windows opens those, as before. One that places none, as
  Default, opens the apps that had a window when it was last left (`open` in the session, by profile). An
  app an earlier profile turned off comes back on asleep, so the Apps list and Status no longer open at
  every switch to Default.
* **Search.** The palette and an agent's `desk.search` ask an app for results only while it has a window;
  otherwise the second letter typed would open Notes, Chat, Database, Git and Terminal. A search that names
  the group still asks.

### Consequences

* Good, because a new desk starts empty: no page of an app loads until the person or Eris uses it.
* Good, because what a person closed stays closed, whatever the profile or their own layout places.
* Bad, because what a page does by itself begins when its window opens: the calendar's reminders, the notices
  of Mail, Chat and Docker, the results of those five apps in the palette. It was so for a closed app and for
  every start but the first.
* Bad, because a person who turned `desk.session.restore` off had every app open at a start, and now has none.
* Bad, because an app has one store for all its windows: one that keeps what it shows there shows the same in
  each. The Terminal, whose tabs are what a person comes back to, now keeps them for each window.
* Neutral: going back to a profile that places no window opens the first window of each app, not its later ones.

## More Information

Code: `packages/runtime/src/frames/start-asleep.ts` (the rule), `policies/session.ts` (`shows`),
`policies/files-windows.ts` (a file's window), `surface/placed.ts` (closed and last open),
`policies/profiles.ts`, `policies/palette.ts`. Tests: `frames/start-asleep.test.ts`,
`frames/start-asleep-desk.test.ts`, `policies/session-shows.test.ts`, `policies/files-windows.test.ts`,
`surface/placed.test.ts`, `policies/palette.test.ts`, `packages/runtime/e2e/start-opens.spec.ts`,
`packages/runtime/e2e/image-windows.spec.ts`, `e2e/specs/session-keeps.spec.ts`. A test that needs an app's window opens it: `openApps` in
`packages/runtime/e2e/shell-helpers.ts`, in `frames/testing.ts` for a page or a unit test, and in
`e2e/support/windows.ts` for the app.
