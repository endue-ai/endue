---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# The talk line is where the desk is searched

Continues [ADR 0729](0729-the-talk-line-stays-a-capsule-open.md) (the talk line stays a capsule,
with a list over it). Amends [ADR 0555](0555-the-talk-line-lies-over-the-canvas-map-with-its-field-first.md)
(what the list above the line shows) and the palette's place in the desk (#304).

## Context and Problem Statement

The desk had two places to type. The talk line (Alt+Space) took a line for Eris and listed
commands by a rule of its own. The palette's overlay (Mod+K) searched the apps, the commands, the
open windows, the settings, what apps published and this computer's files. The person asked for
one: the talk line with the palette's search in its list, the things chosen for the next line as
chips over it. Where does the search run, and what does Enter do when the same words could be a
line for Eris or a thing to open?

## Decision Drivers

* One place to type in the desk; both keys open it
* The first row is what Enter does, and nothing that arrives late changes it
* A sentence said to Eris is not taken for a search, nor sent to an index
* The palette's own window keeps working outside the desk and in a desk without a talk line
* No second copy of what apps already answer as palette providers

## Considered Options

* The talk line's list searches itself, and the palette's key goes to it
* The palette app answers the talk line's queries as a service
* The palette's overlay drawn as the talk line's tray
* Two places, as before

## Decision Outcome

Chosen option: "the talk line's list searches itself", because what ranks over the line's own
option is then known at once, with no page of an app to wake and no answer to wait for before
Enter. The overlay drawn as a tray would leave two fields; the app as a service would put a
round trip before every first row.

* **What is found** (`shell/talk-find.ts`, rated as the palette rates, `shell/talk-rank.ts`): the
  commands, the installed apps and the open windows, at once. Those that hold the words whole are
  `strong`, six at most, and stand over the line's own option. After it: three that match in
  pieces, then the settings, apps' palette providers (their own actions only, ADR 0432), what apps
  published (`search.query`) and this computer's index (`search.system`), five each, 120 ms after
  the typing rests.
* **Only what shows why it is there**: a row of the rest stays when its title or its detail holds
  the words. And only for a name, four words and 64 characters at most: a sentence is searched for
  nowhere. A plain line that finds nothing still lists nothing.
* **Keys**: Enter runs the chosen row, the first until an arrow moves; Mod+Enter runs a result's
  second action, and attaches a window or a file to the next line as a chip. The chosen row says
  both. A row the arrows chose stays chosen while rows arrive.
* **The empty line** lists what was run from here last, five commands and apps (`talk.history` in
  the desk's store), none chosen until an arrow moves to one.
* **While her question waits** (ADR 0725) the line is its answer and lists nothing.
* **The palette's key**: `desk.palette.open` goes to `desk.shell.find` when the desk has it. That
  opens the line, with a caller's query, closes it again when nothing was typed, and answers false
  under a dialog or while an app holds the bottom edge, where the palette's overlay shows as
  before. A command that needs args is asked in the overlay (`desk.palette.ask`), as is a pick.
* **Grants**: the runtime holds `search:read` and `search:system` (`crates/desk-boot/src/grants.rs`):
  names and paths, never contents.
* **Rating**: the words in one piece at the start of a word match wherever that word stands
  (`tips` in "Terminal tips"), in the palette too.

### Consequences

* Good, because the desk has one place to type, and Enter does what the first row says.
* Good, because a line for Eris is never sent to an index, and never loses Enter to a late result.
* Bad, because the runtime holds two more grants.
* Bad, because a command's args and a pick still open the palette's overlay; they move into the
  list in a later step.
* Bad, because a match in pieces (`opf` for "Open a file") no longer runs on Enter: it stands after
  the line's own option.
* Bad, because the rating rule lives twice, in `apps/palette/ui/match.js` and `shell/talk-rank.ts`,
  and must change together.
* Neutral: the palette's window keeps its own history; the index's matches inside a file's
  contents are not listed here.

### Confirmation

`packages/runtime/src/shell/{talk-find,talk-rank,Composer,TalkChrome}.test.ts`,
`packages/runtime/src/commands.test.ts`, `apps/palette/tests/{talk-line,match}.test.ts`,
`crates/desk-boot/tests/desk_folder.rs`, and painted in
`packages/runtime/e2e/{talk-find,shell-windows,shortcuts,view-away,app-commands-closed}.spec.ts`.
