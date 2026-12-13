---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# An endue agent's routines and outputs change from its window

Continues [ADR 0752](0752-an-endue-agents-composer-offers-the-slash-palette.md) and the side of
[ADR 0411](0411-an-agents-window-is-its-conversation.md) and
[ADR 0741](0741-an-endue-agents-side-is-endue-ais-sidebar.md).

## Context and Problem Statement

The side of an agent's window listed its routines read-only and said how many outputs it made,
with a button to endue.ai. On endue.ai the same lists change things: a routine is paused or
resumed, run once now, and deleted after asking; the outputs page lists each file. A reply that
drew a chart, a connector card or a picture shows it in the conversation, which the window cannot
draw. What does the window change, and where does it send the person?

## Decision Drivers

* The routine list acts as endue.ai's: the same switch, Run now, Delete after asking, the same
  refusals in the same words
* A routine's prompt, schedule and webhook stay out of the desk (ADR 0411)
* What the window cannot draw is named, with the way to endue.ai

## Considered Options

* The side changes routines as endue.ai does; Outputs lists the files as the inspector does; a reply
  that drew a widget says so and opens its conversation on endue.ai
* Keep the lists read-only and send every change to endue.ai
* Draw widgets in the window

## Decision Outcome

Chosen option: "the side changes routines as endue.ai does", because the three changes need no
prompt or schedule, endue AI answers each with a short, named result, and the files are already read
for the inspector (ADR 0748).

* **Contract.** `specs/platform/v0`: `updateRoutine` (`status` active or paused), `deleteRoutine`
  and `runRoutineNow` (202 with `started_at`; 409 for a one-time schedule or a run still going;
  429 for a second press within five seconds).
* **Bridge.** `studio.routines.update`, `studio.routines.run` (its `startedAt`, or `refused`:
  `one_time`, `overlap`, `soon`) and `studio.routines.remove`, the shell's alone. A listed routine
  says `oneTime`, which endue.ai neither pauses nor runs early.
* **Window.** Each routine has a switch (none when it runs once), Run now and Delete; Delete asks
  with endue.ai's words. The note under the row says Started, or why not: a run still going, run a
  moment ago, or a routine that cannot be run now (one-time, or one endue AI runs for itself). The
  name opens the routine on endue.ai, New routine its routines page, where a prompt and schedule
  are written. Outputs reads the files when it opens and lists them as the inspector does, each
  opening on endue.ai, with Load more and All outputs on endue.ai.
* **Widgets.** A reply whose work called `visualize`, `render_connector_card`, `generate_image` or
  `show_visual` says it made a chart, card or picture that shows on endue.ai, with Open on
  endue.ai on its conversation.

### Consequences

* Good, because a routine is paused, run or deleted without leaving the desk, and the desk says why
  a run did not start as endue.ai does.
* Good, because no routine prompt, schedule or webhook crosses.
* Bad, because a routine is made and edited only on endue.ai.
* Bad, because widgets are named, not drawn; the list of widget tools follows endue.ai's.

### Confirmation

`crates/desk-platform/tests/routines_change.rs`, `crates/desk-core/tests/studio/routines.rs`,
`packages/runtime/src/surface/endue/side-routines.test.ts`,
`packages/runtime/src/surface/endue/side.test.ts`, `desktop/desk/src/shell-studio.test.ts`, and
`packages/runtime/e2e/endue-side.spec.ts`.
