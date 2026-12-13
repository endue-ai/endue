---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# The talk line stays a capsule open, and what goes with a line sits over it

Amends [ADR 0407](0407-the-talk-line-names-what-a-line-is-about.md) and
[ADR 0555](0555-the-talk-line-lies-over-the-canvas-map-with-its-field-first.md) (the open line's two
rows), [ADR 0460](0460-the-talk-line-goes-to-an-agent-and-agents-float.md) (a line no window takes
is given back) and [ADR 0725](0725-her-question-waits-on-the-talk-line-until-it-is-answered.md)
(where her question sits).

## Context and Problem Statement

A review of the open talk line found three faults. A line sent to an endue agent stayed in the
field: it went out as an event for the agent's window (ADR 0407), no window takes that event, and
the line was given back with a notice (ADR 0460), so a send looked like nothing had happened. The
second row's "who answers" lay across the agents, microphone and key columns, so a long agent name
spread the three apart and narrowed the field. And the agent's name stood twice, on the chip and in
"who answers", whose press opened the same list as the + beside it. The person asked for a simpler
line that stays a capsule when it opens, with its list and what goes with a line read as one piece.

## Decision Drivers

* Open, the line is the capsule it is at rest: one row
* Each thing is said once: who the line goes to, and what goes with it
* A sent line leaves the field; it comes back only when the send failed, with the reason
* The line cannot be addressed to who cannot take it
* The list, the chips and the line read as one object while the list shows
* The compositor draws parts as before: no change under `compositor_window`

## Considered Options

* One capsule, chips over it, and one tray around the list, the chips and the capsule
* Chips that ride on the capsule's top edge
* Chips folded to a count while the list shows
* Keep the two rows and only drop the duplicates

## Decision Outcome

Chosen option: "one capsule, chips over it, and one tray", because it leaves the least on the line,
keeps every chip in sight while the person searches, and makes one object of what was three.

* **The row** (`shell/TalkChrome.ts`, `bottom.css`): open, `[grip] [face] [field] [one button]`, 640
  by 48 with the folded pill's radius. The face is Eris's orb or the agent the line goes to; the
  button is the microphone, and Send (`shell.send`, what Enter does) once the field holds words. The
  key that opens the line shows folded only. The agents button, "who answers", the agents' menu and
  the Attach button are gone.
* **What goes with the next line** sits over the capsule as chips (`.talk-with`, `talk-over.css`):
  the agent chosen while the line is open (folded, the line names it), what a sweep handed over
  (`talk-context.ts`, moved from the sweep bar) and the attachments. Folded, the chips that remain
  stay in sight.
* **The list** opens over the chips. While it shows (`data-listed`), one tray holds the list, the
  chips and the capsule, and the capsule keeps its own edge in it. Her waiting question sits over
  it all. A pill placed high turns the stack over.
* **`@`** lists who the next line goes to (`talk-choices.ts`): Eris, whose row says which brain
  answers her (FT-01), then the agents by the words after the `@`, then her helpers. A pick floats
  the agent and leaves the line open and empty.
* **Who can take a line** (`canTake`, `talk-address.ts`): Eris and the local agents. An endue agent
  or one of the directory is no address: called up, it floats, the line stays with Eris, its row
  and its profile's press open its window. The `desk:talk-agent-line` event and its notice go.
* **Attach** is the command `desk.shell.attach`, which the list offers; a drop and a paste work as
  before.
* **Parts** (`desktop/desk/src/compositor-system.ts`): the chips and her question are boxes of
  `desk.talk` and `desk.bottom`, the tray one of `desk.overlays`, so windows never cut them.

### Consequences

* Good, because a send always empties the field, and an agent that cannot take a line cannot be
  chosen for one.
* Good, because the open line is one row whose parts no name can spread, and nothing is said twice.
* Bad, because an endue agent cannot be written to from the talk line until its window holds a
  conversation; `canTake` is where that arrives.
* Bad, because Attach has no button: a drop, a paste or the command.
* Bad, because the brain that answers Eris is one step away, in her row of the `@` list and the
  face's title, not on the line.
* Neutral: Eris, out over the pill, can stand on the middle of a long row of chips, as she could on
  the attachments' row before. The palette's search (Mod+K) and picks in this list are later steps.

### Confirmation

`packages/runtime/src/shell/{TalkChrome,Composer,talk-address,talk-place,attachments,agent-floats}.test.ts`,
`desktop/desk/src/compositor-system.test.ts`, and painted in
`packages/runtime/e2e/{talk-address,shell,shell-talk,sweep}.spec.ts`.
