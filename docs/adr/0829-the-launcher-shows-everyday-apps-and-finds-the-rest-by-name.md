---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# The launcher shows the apps of every day and finds the rest by name

Amends [ADR 0808](0808-the-launcher-names-apps-as-their-windows-and-groups-them.md) (the launcher
names apps as their windows do and groups them): the names stand, and its six parts become two.

## Context and Problem Statement

The launcher listed every app that opens on the desk: 44 tiles in six parts. Seventeen of them are
seldom opened from a tile. Nine open when a file of their kind is opened (Sheets, Docs, Slides,
Reader, Images, Player, Data, Archives, Web), and eight are what Eris works with or what sets the
desk up (Computer, System, Shortcuts, Memory, Routines, Usage, Mac Windows, Inspector). The grid
read as a wall: a person who opened the launcher for Mail read past all of them.

## Decision Drivers

* The grid holds what a person opens by hand, the apps of every day first
* No app is removed, turned off or renamed: a file still opens its viewer and Eris keeps her tools
* Every app is still found from the launcher by its name
* A community app, or one installed later, shows without a change to the launcher
* No spec change, and an app cannot hide itself

## Considered Options

* Two lists of the desk's own apps in the launcher: the apps of every day, and the apps something
  else opens, which have no tile until their name is typed
* Keep the six parts and fold each one (still 44 tiles to learn, and a fold to remember per part)
* A field in the app manifest that keeps an app out of the launcher (a spec change, and a
  community app could then hide itself from the person)
* Turn the seventeen off or leave them out of the installer (a file would lose its viewer and Eris
  her tools)

## Decision Outcome

Chosen option: "two lists in the launcher", because it changes only what the grid draws: the apps,
their commands and every other way to open them stay as they are.

* With nothing typed the grid has two parts, each by name: every day (Browser, Mail, Chat,
  Calendar, Notes, Today, Terminal, Git, Git Studio, Agents, Local agents) and more apps (any app
  neither list names, community apps among them).
* The seventeen have no tile. What is typed goes over every app, as before, so "sheets" finds
  Sheets; one line under the parts says that a name finds them.
* The Recent row holds what was opened from the launcher, an app without a tile too.
* The lists live in `apps/launcher/ui/model.js`; a test holds every id they name to a built-in app
  that opens on the desk.

### Consequences

* Good, because the grid of today's desk goes from 44 tiles in six parts to 27 in two, and the
  apps of every day are the first thing read.
* Good, because nothing else moves: the palette, Eris, the keys and a file's opener find and open
  every app as before.
* Neutral, because a new built-in app stands in "more apps" until a list names it.
* Bad, because a person who pressed the tile of Sheets or Routines now types its name; a place in
  Settings that opens Eris's tools is a later change.
* Bad, because an app without a tile that failed to load says why only once it is found.
* Bad, because the look-alike pairs (Git and Git Studio, Agents and Local agents) are still two
  tiles; one tile for a pair is a later change.

## More Information

Issue #1756. The names a tile shows are ADR 0808's; the launcher itself is
[ADR 0217](0217-the-desk-ships-no-dock-and-a-launcher-opens-apps.md)'s.
