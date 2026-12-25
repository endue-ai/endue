---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# A run's card says what it holds, through view facets

Builds on ADR 0087 and ADR 0103 (universal views), ADR 0542 (Needs you) and the sources of #863,
#849, #851, #853 and #856.

## Context and Problem Statement

A card on Fleet's board says what a run is and why it waits. What the run costs and touches (the
tokens it used and how close its account is to a limit, the processes and ports it started, where
they connected, the files it changed, and after it ended what it left running) lives in Usage,
Ports, Traffic and Git, each matched to the run by hand. Issue #871 asks the card to say it, read
from those apps' own commands, and to open each app at the run.

## Decision Drivers

* Fleet is a community-shaped app: no grant of another app's, only `cmd:invoke` of their commands
* A source that is not installed, refused or unsupported draws nothing, not a zero or an error
* With 500 runs only the cards in view ask, and nothing asks while the board is hidden
* Every universal view can use it, not only Fleet's (ADR 0103)

## Considered Options

* A facet in the view language: a field whose value comes from a command with the entry's fields
* Fleet's page asks each app and draws the numbers itself
* The core joins the sources into the run item

## Decision Outcome

Chosen option: "A facet in the view language". The board is a universal view already, so a facet
is one line of `view.json` per source, and another view can say what its entries hold the same way.

* **Spec.** `UniversalView.facets` (12 at most) of `UniversalFacet`: `command` and `args` (templates
  over the entry and the view's clock), `entries` (the dotted path to the list in the answer, every
  list on the way spread), `where` (templates over the entry), `map` (`title`, `detail`, `start`,
  `value`, several value paths added), `aggregate` (`count`, `sum`, `latest`, and `max`, which
  `stat` gains too), `full` (the value that fills a thin bar), `text` or `textMessage` over
  `{count}`, `{value}`, `{values}` and `{answer.<path>}`, `when`, `actions`, `refresh` (seconds, 10
  at least) and `changed` (`{ event, ids }`). Optional, so every view validates as before.
* **Asking.** The SDK's loader asks for the entries the element says are in view (`desk-facets`,
  after each drawing and each scroll that changes what intersects) and those the page shows itself
  (`showFacets`, a detail); again when an entry's fields change, when an event named by `changed`
  names it, and every `refresh` seconds (10) while in view; never while the page is hidden. A
  command that is not registered, is refused or answers `unsupported: true` turns the facet off: it
  is asked no more and drawn nowhere. Another failure keeps what was found.
* **Drawing.** The count form on cards (attention, list, board, timeline): the facet's text, or
  its title and number, and with `full` a thin bar; nothing without a kept item. The `detail`
  presentation draws the list form: the kept items as rows with every action of the facet, the
  first on Enter, with `{item.<path>}` in their args; then one line naming each source that is
  off, by the app's `source.<provider>` message.
* **Fleet.** Seven facets: tokens (`desk.agents.usage` by session since yesterday), the tightest
  limit window of the run's program (`endue.usage.left`, `max` of `usedPercent`, `full: 100`), the
  ports it listens on (`endue.ports.list` by run), destinations and how many are new
  (`endue.traffic.destinations` by run), changed files with lines added and removed
  (`endue.git.state` for its folder, which gains `files`, `added` and `removed`), and after it
  ended what it left (`endue.ports.left` by run). A chip opens its app at the run; Fleet's detail
  (`desk.fleet.details`, key `i`) lists each, and Stop under "Left behind" runs Ports' reviewed
  `endue.ports.stop`. Ports and Traffic know a run by its local run id, so those facets ask only
  for runs under `desk.agents.local`.
* **No `changed` in Fleet.** Usage's events need `events:subscribe`, which Fleet does not hold, and
  Ports and Traffic publish none; the run's own item changing and the 10 s refresh keep it current.

### Consequences

* Good: Fleet gains `cmd:invoke` for eleven commands and no other permission; each app keeps its
  own reviews, and an app that is missing simply leaves its facet out.
* Good: any universal view can say what its entries hold with the same lines.
* Bad: each card in view asks up to seven commands every 10 seconds and when its run steps; a busy
  run (a step a second at most) asks more often.
* Bad: the token total is what the session used since yesterday (`agents.usage` takes quarter-hour
  spans and the clock offers days), so a session older than that shows less than its whole.
* Bad: the ports facet counts listening ports, one row per port; the detail names each process.
* Neutral: `endue.usage.open` takes no session yet, so Usage opens on its own page.

## More Information

Issue #871. Spec change in `specs/view/v0` (facets, `max`). By hand: real Claude Code and Codex
runs on a Mac with Usage, Ports, Traffic and Git installed.

Amended by [ADR 0969](0969-the-work-map-takes-fleets-place-on-the-agent-bar.md): the Fleet app is gone. The facets, `max`
and the lines `endue.git.state` counts stay.
