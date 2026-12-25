---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# An endue agent's Studio changes in its window

Continues [ADR 0232](0232-the-studio-board-follows-endue-ai.md) (the Studio board follows endue.ai)
and [ADR 0741](0741-an-endue-agents-side-is-endue-ais-sidebar.md) (an endue agent's side is
endue.ai's sidebar).

## Context and Problem Statement

endue.ai's Studio is a canvas of the agent's parts; pressing one opens an inspector over it, where
the part is changed and saved. The Studio tab of the desk's window for the same agent draws the same
canvas, but every part of it opened the Agents app's Studio in another window, which changes fewer
parts than endue.ai and lays them out differently. A person changing a prompt left the agent they
were looking at. How does a part change where it is shown?

## Decision Drivers

* The same agent changes the same way on the desk as on endue.ai, without leaving its window
* The token stays in the core; the page calls the studio.* methods the Agents app already uses
* Parts move into the window one at a time; until a part's turn, nothing it does today is lost

## Considered Options

* An inspector over the right of the window's Studio tab, with endue.ai's panels, part by part
* Open the Agents app's Studio at the part, as before, and grow the Agents app instead
* Open endue.ai's Studio in the browser

## Decision Outcome

Chosen option: "an inspector in the window, part by part", because the person stays with the agent
they are changing, the board shows a save at once, and the parts the window does not change yet
keep opening the Agents app as they did.

* **Bridge.** `StudioShellBridge.edit` (the shell's `studio.agents.update`, `.prompt.update`,
  `.models`, `.setStatus` and `.remove` under `studio:manage`). No contract changes.
* **Inspector.** `surface/endue/inspect/`: a panel over the right of the Studio tab with the part's
  title, a close button (and Escape), its fields and a foot with Cancel and Save. A draft holds only
  the fields the person changed; Save is offered only when the draft changes something, sends only
  that, then the agent and its facets are read again without the board going back to reading
  (`keepAgent`), so a save shows on the board and in the window at once. Typing never draws the
  inspector again, so the caret stays where it is while the desk reads conversations.
* **Parts here.** Profile (display name, handle, role, intro, language, the agent's ID), Prompt (the
  instructions, a new revision on save, restoring an earlier one), Model (the default chat model from
  the agent's models, or the platform's default) and Settings (visibility, chat retention, turning
  the agent off or on, Delete Agent after asking). Every other part opens the Agents app's Studio,
  and the inspector closes.

### Consequences

* Good, because the parts people change most change where the agent is shown, in endue.ai's words.
* Bad, because for now two places change an agent's Studio: the window for these four parts, the
  Agents app for the rest, until the next steps bring the rest in.
* Bad, because the model's fallback, routing and auto selection are only shown; they change on
  endue.ai.

### Confirmation

`packages/runtime/src/surface/endue/inspect.test.ts`, `windows.test.ts`,
`desktop/desk/src/shell-studio.test.ts`, and `packages/runtime/e2e/endue-inspect.spec.ts`.
