---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# She closes the windows her work is done with

Builds on her work's islands
([ADR 0800](0800-her-works-windows-gather-in-islands-beside-the-persons.md)), the log of closed
windows ([ADR 0124](0124-eris-knows-closed-windows-and-every-command.md)), the offers she makes in
words ([ADR 0625](0625-eris-tells-what-matters-from-one-local-feed.md)) and a split request's parts
([ADR 0781](0781-she-splits-a-request-into-parts-that-run-at-once-and-sums-them-up.md)).

## Context and Problem Statement

An island gathers the windows a request opened while Eris worked on it. They stayed open after the
work: a request that looked up five pages left five windows, though only its answer mattered, and
the person closed each by hand. The person asked that she close them herself once she judges they
are no longer needed, that a result never goes that way, and that what she closed comes back with
one press.

## Decision Drivers

* A window the person made theirs is never closed for them
* A result stays: closing what she made is worse than leaving a window too many
* Her own work is not broken: an app she comes back to still shows what it showed
* What she closed comes back with one press, where it was
* The person says how much she does on her own

## Considered Options

* Close a window as soon as her call there is done
* Close what the request only looked in, once the request's tasks ended
* Keep only the place she worked in last
* Let her brain alone decide, through a tool

## Decision Outcome

Chosen option: "Close what the request only looked in, once the request's tasks ended", with a
tool for her own judgment beside it.

* **Used up.** A window of an island is used up once every task of the line that worked in it
  ended well, every call of hers there only looked, and six seconds passed. A task that goes on
  from them in the line keeps their windows, as it may come back to them; a part of a split request
  that runs beside them does not, unless it is at the same app.
* **Looking and making.** A call only looks when its command only reads (`readOnly`) or only moves
  what a window shows: its last word is one of `open`, `go`, `back`, `forward`, `reload`, `stop`,
  `scroll`, `find`, `zoom`, `follow`, `navigate-key`. Any other call may have made or changed
  something, and its row is marked (`Row.made`): the window is a result and stays. A word not
  listed counts as making, so a mistake leaves a window open and never closes a result.
* **The person's.** She never closes a window the person put the keys in, moved, resized, pinned
  or brought back, the window in use, a window of the island the person is looking at, a floating
  or filling window, or one whose app holds a buffer with unsaved changes or a terminal with a
  program running. The keys count as the person's when the window in use changes to an island's
  window other than by its opening or by the island giving the keys back.
* **How she goes about it** (`desk.islands.closing`, Settings › Eris voice › Work islands): `tell`
  (the default) closes a used-up window and the island's card says how many she closed; `quiet`
  closes it and the card says nothing; `ask` lists the used-up windows on the card with a button,
  and she asks once per request, when its work ended, in one line answered in words.
* **Coming back.** She closes a window as the person's own close does, so the log of closed
  windows keeps its place, size and tabs. The card's line reopens every window she closed for the
  request, a row its own; each comes back into its island, which comes into sight, and is the
  person's from then on. What she closed is remembered while its request is in the task list.
* **Ended, an island lists what the work left**: the places with a window still open, what failed,
  and the line about what she closed; the answers of the work it handed off stay too
  ([ADR 0826](0826-the-work-map-shows-handed-work-and-keeps-what-ended.md)).
* `desk.islands.close` closes the used-up windows of an island (with `all`, every window the work
  opened there that is not the person's and holds nothing unsaved) and `desk.islands.reopen`
  brings back what she closed. Both are offered to her brain, so she closes windows herself when
  she judges her work no longer needs them, and to the person's words.

Closing as soon as a call is done was the round-5 mockup. It was dropped because her next call to
the same app, seconds later, would find its window gone and the page it showed with it. Keeping
only the last place closes a document she wrote before her last step. Her brain alone would close
nothing on the days it forgets the tool.

### Consequences

* Good, because a request that only looked things up leaves no window behind, and one that made
  something leaves that window
* Good, because nothing the person touched, pinned or left unsaved is closed for them
* Good, because one press on the card brings back what she closed, in its island
* Bad, because looking and making are told apart by a command's last word where its manifest does
  not say `readOnly`: an app that names a look-up otherwise keeps its window open
* Bad, because a window she only read, and that the person wanted kept, closes after six seconds;
  it reopens from the card, and `ask` avoids it
* Bad, because windows stay open until the request ends, also those of a step done long before

## More Information

`packages/runtime/src/islands/`: `looks.ts` (which calls only look), `spare.ts` (which windows are
used up), `close.ts` (closing, reopening), `ask.ts` (her question), `close-commands.ts`, and the
card's lines in `model.ts` and `card.ts`. `packages/runtime/src/eris/turn-model.ts` marks the row.
Issue 1669. To follow: tidying by words and when a window covers the one in use, and the motion.
