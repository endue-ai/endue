---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# The launcher names apps as their windows do and groups them by what they are for

Builds on [ADR 0393](0393-database-visible-messages-and-manifest-titles.md) and
[ADR 0458](0458-the-desk-speaks-six-languages.md) (an app's titles come from its catalog in the desk's
language).

## Context and Problem Statement

A Korean desk showed 41 apps in the launcher, every one by its manifest's English name, in one A to Z
grid: "Notes" in the launcher opened a window titled "메모". Look-alike pairs (Git and Git Studio,
Docker and Docker Studio) sat apart or together only by the alphabet, and on a laptop screen the last
row lay under the talk line. People who open the launcher to find an app had to know its English
name and read the whole grid.

## Decision Drivers

* The tile and the window say the same name, in the desk's language
* The English name still finds the app, so nobody has to learn a second name
* Apps stand by what people use them for, every day first
* A community app needs nothing new in its manifest and still shows
* Nothing of the grid hides under the desk's own chrome

## Considered Options

* A desk command, `desk.apps.names`, that answers each app's window title in the desk's language,
  read by the launcher; parts by a table of the built-in apps' ids in the launcher
* A `category` field in the app manifest (a spec change every app would have to fill)
* Localise `app.list` for every app that calls it (changes what the core's answer means)

## Decision Outcome

Chosen option: "a desk command and a table in the launcher", because the runtime already holds the
titles in the desk's language (the app host reads every catalog for its windows), and a table of the
desk's own apps groups them without a spec change.

* `desk.apps.names` (runtime, owner desk, not an agent tool) answers `{ apps: [{ id, name }] }`, the
  name being the app's first surface title as the app host has it in the desk's language, else its
  manifest's name. The launcher declares `cmd:invoke` for it.
* A tile shows that name; the manifest's name is its alias and is matched as typed, so "notes"
  finds 메모. With no answer, the tile keeps the manifest's name.
* With nothing typed the grid stands in parts: every day, view and make, development, Eris and
  agents, system, and more apps (any app the table does not name, community apps among them). A
  search is one list without part titles. Up and down move by the laid-out rows across the parts.
* The page leaves 112 px under its last row and scrolls a chosen tile clear of the talk line.
* Routines gets a window title in each language, as every built-in app now has one.

### Consequences

* Good, because the launcher, the window and the palette say one name in the desk's language.
* Good, because a person finds an app by what it is for, not by its first letter.
* Neutral, because a new built-in app lands in "more apps" until it is added to the table.
* Bad, because the look-alike pairs are still two apps; making one a view of the other is a later
  change of those apps.
