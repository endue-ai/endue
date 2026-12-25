---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# The work map takes Fleet's place on the agent bar

Brings back the map of [ADR 0804](0804-the-way-to-an-island-glides-and-a-map-shows-every-island.md)
and [ADR 0826](0826-the-work-map-shows-handed-work-and-keeps-what-ended.md), which
[ADR 0904](0904-her-tasks-button-takes-the-place-of-the-work-map.md) took away; her tasks button of
that decision stays. Supersedes
[ADR 0543](0543-fleet-tells-each-run-that-needs-you-in-one-notice.md) and takes back the Fleet app of
[ADR 0542](0542-needs-you-is-an-attention-view-fleet-counts.md) and
[ADR 0544](0544-a-runs-card-says-what-it-holds-through-view-facets.md); what they gave the view
language stays.

## Context and Problem Statement

The desk showed what is at work in two ways that did not know each other. Fleet, first on the agent
bar, was a board of every agent's runs in lists and columns, kept by an overlay that ran from the
start of the desk. The work map drew the person's own windows and each piece of Eris's work as islands
and went there on a press, until ADR 0904 took it away because its button stood oddly over the cards
in the top right. The person, shown both, asked for Fleet to go and the map to stay. Which one place
shows the work, and where does its button stand?

## Decision Drivers

* One picture of the work, in the desk's own terms: windows, islands, going there
* The button has one fixed place and lies over no window
* No resting page only to count runs
* Nothing another part reads is taken from it: run items, approvals, the view language

## Considered Options

* The map comes back with its button in Fleet's place, and Fleet goes
* Fleet goes and her task panel alone shows the work
* The map comes back over the island cards, as before ADR 0904, and Fleet goes
* Keep both

## Decision Outcome

Chosen option: "the map comes back with its button in Fleet's place, and Fleet goes", because the map
shows where the work is and takes the person there, which neither a list nor a board does, and the top
of the agent bar is a place the person already looks to for the work.

* **The button.** First on the agent bar, a rule under it, with no number: how the work stands is her
  seat's to say ([ADR 0841](0841-the-desks-edges-keep-five-places-and-eris-holds-the-rest.md)). It is
  there while her work gathers in islands (`desk.islands.on`), and it steps aside where Fleet's did:
  with `desk.shell.edges` `one` the rail's work card opens the map instead.
* **The map** opens at any time. Before any island it holds the person's own work and one line that
  says what will show there; `desk.islands.map` answers an empty list then, where it used to fail.
  "work map" typed or said opens the map again, not her tasks. While the screen is shared it stays
  closed and says why.
* **Fleet goes**: the app `desk.fleet` with its commands, settings, notices and tones, its number on
  the agent bar (`desk.bar.fleet`), its rows in the work card, and its source in Eris's feed with the
  setting `desk.eris.feed.fleet` ([ADR 0625](0625-eris-tells-what-matters-from-one-local-feed.md)). A
  notice still kept in its name is no item of the feed.
* **What stays**: runs as items and their registry (ADR 0100, 0540, 0541), the watch over agents in
  terminals (`desk.agents.watch`), `endue.permissions.review`, `approve`, `deny` and `cancel-run`, and
  the view language's `attention` type and facets, which any app's view may use. `specs/` does not
  change.

### Consequences

* Good, because one button shows the work and goes to it, and nothing runs only to count
* Good, because the map no longer stands over a window or a card
* Bad, because an agent started by hand in a terminal is no longer listed with the others, and its
  finish, its failure or its question raises no notice of its own: its window, the terminal's bell and
  the agent's face on the desk say it. An approval still raises its card or her question
* Bad, because a run's tokens, ports and changed files no longer stand on one card: Usage, Ports,
  Traffic and Git Studio each show theirs
* Bad, because the `attention` view and the facets have no built-in app that draws them now
* Neutral, because a setting `desk.fleet.*` left in `init.yaml` does nothing

## More Information

Code: `packages/runtime/src/shell/bar-map.ts` (the button), `SideBar.ts`, `rail-cards.ts`,
`packages/runtime/src/islands/MapPanel.ts`, `map-tiles.ts`, `map-tile.ts`. Tests:
`islands/MapPanel.test.ts`, `islands/map-tiles.test.ts`, `shell/SideBar.test.ts`,
`packages/runtime/e2e/islands.spec.ts`. `docs/ko/desk-structure.md` needs no change.
