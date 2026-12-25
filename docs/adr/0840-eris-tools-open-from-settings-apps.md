---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# Eris's tools open from Settings › Apps

Follows [ADR 0829](0829-the-launcher-shows-everyday-apps-and-finds-the-rest-by-name.md) (the launcher
shows the apps of every day and finds the rest by name), which left "a place in Settings that opens
Eris's tools" for a later change.

## Context and Problem Statement

Eight apps are what Eris works with or what sets the desk up: Computer, System, Shortcuts, Memory,
Routines, Usage, Mac Windows and Inspector. Since ADR 0829 they have no tile in the launcher and are
found only by typing a name the person has to know. Settings named none of them: Settings › Apps
showed the apps' own settings and a way to the Apps window. A person who wants one of them, or the
desk's own settings pages, has no place that lists them.

## Decision Drivers

* One place lists them, by the names their windows carry in the desk's language
* They open as a tile opens an app: a turned-off one turns on, a failed one says why
* The launcher, the palette, the Apps window and the apps' manifests stay as they are
* The list cannot drift from the launcher's without a test saying so
* No new Settings section, icon or spec change

## Considered Options

* A group, "Eris's tools", first in Settings › Apps, after the way to the Apps window
* A Settings section of its own (a new icon, its own words and search terms, and one more place
  to look for apps)
* Tiles back in the launcher, in a part of their own (undoes ADR 0829's grid)
* A field in the app manifest that marks a tool (a spec change, and an app could then place itself
  in Settings)

## Decision Outcome

Chosen option: "a group first in Settings › Apps", because that is where a person looks for apps,
and it adds rows to a section that is already there.

* The group lists each installed tool by its window's title in the desk's language (`windowTitle`
  over the app host's list, the source `desk.apps.names` answers from), in name order, each with one
  line from the settings window's catalogs and an Open button.
* Open closes Settings and runs `desk.apps.open { app }`, as the launcher's tile does. A turned-off
  tool says so and still opens, which turns it on; a failed one says why and has no Open: the Apps
  window above it is where it is fixed. Turning a tool on or off stays in the Apps window.
* Mac Windows has no row off macOS; Computer and Shortcuts keep theirs, as their pages say what
  works on this OS. A tool that is not installed has no row; with none left the group is not drawn.
  It is drawn only while `desk.apps.open` is defined.
* The window's search finds Settings › Apps by a tool's name, id and line, and by the group's words;
  typed words narrow the group to the tools that hold them.
* The rule: the tools are the ids in the launcher's `TYPED` list (`apps/launcher/ui/model.js`) whose
  manifest opens no file (`contributes.files`). The runtime keeps them as a constant
  (`settings-ui/eris-tools.ts`), since it imports nothing from an app folder, and a test reads both
  lists and every app's manifest, so neither list changes without the other.

### Consequences

* Good, because the eight are found by name in one place again, and open the way a tile opens them.
* Good, because nothing else moves: the launcher's grid, the palette, the Apps window and every
  manifest are as they were.
* Neutral, because a tool's line is the settings window's words, not its manifest's description,
  which is long and in English only; a new tool needs a line in the six catalogs.
* Bad, because a new built-in tool appears here only once the launcher's list and this constant
  both name it; the test fails until they agree.
* Bad, because a failed tool's row gives the core's reason as it was written, in English on any
  desk.

## More Information

Issue #1789. The launcher's lists are ADR 0829's; the names a tile shows are
[ADR 0808](0808-the-launcher-names-apps-as-their-windows-and-groups-them.md)'s.
