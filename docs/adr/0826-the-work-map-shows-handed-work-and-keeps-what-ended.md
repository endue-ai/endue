---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# The work map shows handed work and keeps what ended

Builds on the map of the islands ([ADR 0804](0804-the-way-to-an-island-glides-and-a-map-shows-every-island.md)),
the islands and their cards ([ADR 0800](0800-her-works-windows-gather-in-islands-beside-the-persons.md))
and what an ended card lists ([ADR 0802](0802-she-closes-the-windows-her-work-is-done-with.md)).

## Context and Problem Statement

The map drew an island by its windows only. Most of her work hands a request to agents and opens
no window, so those tiles were empty boxes that said "no window", and the map said less than the
cards. An island whose work ended left the map a minute later with its card, so the map the person
opens with "work map" or "show all the work" listed only what went on at that moment. An ended card
kept only the pieces that failed, so an answer that came back could not be opened from it, and an
island where one of two handed pieces failed read as wholly failed. The tile the person was at was
marked by a border colour only, the same white as the focus ring. How does the map show the work
as it is, and keep what ended within reach?

## Decision Drivers

* The map says at least what the cards say, for work with windows and work without
* What ended is seen and reachable until the person is done with it, without crowding the desk's edge
* How an island stands reads true at a glance: wholly failed, partly failed or done
* Nothing new outside the runtime, and nothing stored

## Considered Options

* The tile draws the handed work; the map keeps what ended under "Ended" until it is put away
* Keep the cards of what ended at the edge until put away, and the map with them
* Keep the map to what goes on now, and send "show all the work" to her list of requests

## Decision Outcome

Chosen option: "the tile draws the handed work; the map keeps what ended under 'Ended' until it is
put away".

* **Handed work in the tile** (`map-tile.ts`). A tile of an island with no window draws its pieces
  of work in its box, one line each (the agent and its mark), at most four and how many more, with
  her plan's progress while it works. The line under it counts the work handed off and how much
  failed ("Handed: 2 · Failed: 1") in place of "no window".
* **What ended stays on the map** (`model.ts`, `map-tiles.ts`, `MapPanel.ts`). `islandsOf` with
  `keep` lists an ended island past its minute; the map asks for that, the cards do not, so a card
  still goes a minute after its work ended. On the map the ended islands follow those at work,
  under "Ended", with one button that puts them all away; with none left the map closes. An ended
  tile shows no number: a request has its number while it runs, and a new request may have it now.
  The map's button stays while the map has an island.
* **An ended card keeps its answers.** A piece of handed work that ended well keeps its row and the
  button that opens the agent's window, beside what failed and what has a window.
* **Partly failed.** An ended island where a handed piece failed and another ended well is
  `partial`: the cross of failed on the warning's colour, "Partly failed" in words. It is `failed`
  when her turn failed or no piece ended well.
* **Where the person is, in words.** The tile they are at says "You are here" beside its border.

Keeping the cards of what ended at the edge would put every finished request between the person and
their windows until they clear it, which is what the minute was for. Sending "show all the work"
elsewhere would leave the map as narrow as its name was wrong about.

### Consequences

* Good, because a request handed to agents shows on the map who works on it and how each piece
  stands, as its card does
* Good, because what ended stays one press away until the person puts it away, and the edge of the
  desk stays as clear as before
* Good, because a request where only some work failed no longer reads as a failure, and an answer
  that came back can be opened from its card
* Bad, because the islands still live in the runtime's state only: after a restart none is shown,
  ended or not (ADR 0800)
* Bad, because the map keeps only as many ended requests as the task list keeps (`KEPT_ENDED`, five)
* Bad, because "partly failed" is one more mark to learn, beside the task panel's

## More Information

`packages/runtime/src/islands/`: `model.ts` (what is kept, what is partial), `map-tiles.ts` (what
ended comes last), `map-tile.ts` (a tile), `MapPanel.ts` (the Ended part and its button),
`card.ts` and `islands.css` (the mark), `Islands.ts` (the map's button). Issue 1750.

Taken back by [ADR 0904](0904-her-tasks-button-takes-the-place-of-the-work-map.md) and in force again by
[ADR 0969](0969-the-work-map-takes-fleets-place-on-the-agent-bar.md): the button stands first on the agent bar, and the
map opens with no island too.
