---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# A pair of look-alike apps stands as one tile in the launcher

Amends the last consequence of [ADR 0808](0808-the-launcher-names-apps-as-their-windows-and-groups-them.md)
(the look-alike pairs are still two apps) and the "Every day" list of
[ADR 0829](0829-the-launcher-shows-everyday-apps-and-finds-the-rest-by-name.md).

## Context and Problem Statement

After ADR 0829, "Every day" held eleven tiles, and four of them were two pairs: Git and Git Studio
show one repository two ways, Agents and Local agents show the same local agents (Agents' Home
holds them as cards, [ADR 0112](0112-endue-and-local-agents-share-one-card-home.md)). Docker and
Docker Studio do the same for one engine in "More apps"
([ADR 0263](0263-docker-studio-beside-endue-docker.md)). Each pair took two tiles with one icon
between them, and a person had to know which of the two they wanted before opening either.

## Decision Drivers

* One tile for one thing a person wants: a repository, an engine, their agents
* Both apps stay two apps: ids, commands, keys and stored settings are unchanged
* Each app of a pair opens the other, so no tile hides an app that cannot be reached
* No spec change, and an app cannot hide itself or another

## Considered Options

* A table of pairs in the launcher: the second app has no tile while its pair can open
* Merge each pair into one app, or retire one of each (moves commands, keys and settings)
* A manifest field that names an app's pair (a spec change, and a community app could hide another)
* One tile with a second action or a choice of which app to open (a new kind of tile to learn)

## Decision Outcome

Chosen option: "a table of pairs in the launcher", because it changes only what the grid draws.

* `PAIRS` in `apps/launcher/ui/model.js`, next to `DAILY` and `TYPED`, names the second app of
  each pair and the app whose tile stands for it: Git to Git Studio, Docker to Docker Studio, and
  Local agents to Agents. The graphical app stands for Git and Docker; Agents stands for its pair
  because its Home holds every agent, the local ones among them.
* The tile that stands keeps its own app's name and icon, as its window says (ADR 0808).
* The second app has no tile while its pair has one that can open, turned off or not
  (`desk.apps.open` turns an app on). When its pair is not installed, does not open on the desk or
  failed to load, the second gets its tile back in the part its pair stands in.
* What is typed goes over every app, as before: "git" finds Git and Git Studio, and the name
  typed is the app opened. The Recent row holds what was opened, the second of a pair too, and the
  line that says a name finds the apps without a tile counts it.
* "Every day" holds nine tiles: Browser, Mail, Chat, Calendar, Notes, Today, Terminal, Git Studio
  and Agents.
* Each app of a pair has a button in its header that opens the other with `desk.apps.open`: Git
  and Git Studio, Docker and Docker Studio, Agents and Local agents open each other. Those buttons
  are the apps' own changes; this decision relies on them.

### Consequences

* Good, because "Every day" goes from eleven tiles to nine, and a pair reads as one thing.
* Good, because nothing else moves: the palette, Eris and the keys open each app of a pair.
* Neutral, because a new look-alike pair stands as two tiles until the table names it.
* Bad, because a person who opened Git from its tile now types its name or goes through Git
  Studio's header.
* Bad, because the tile does not remember which app of its pair was opened last.

## More Information

Issue #1790. Today's pair needs nothing: `desk.today` is a view app with no tile, opened from the
Today card. A test holds every id the table names to a built-in app that opens on the desk, in no
two pairs and not in `TYPED`.
