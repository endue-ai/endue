---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# The rest of an endue agent's sheet opens in its window

Continues [ADR 0747](0747-how-requests-reach-an-endue-agent-change-in-its-window.md) (how requests
reach the agent) and the inspector of [ADR 0742](0742-an-endue-agents-studio-changes-in-its-window.md).

## Context and Problem Statement

After ADR 0747 the board's Character button, its Wallpaper line, the Outputs and Workspace actions,
and Analytics and Relations at its foot still opened the Agents app, whose Studio has none of them.
On endue.ai each is a panel: a character studio that makes pictures with the person's credits, a
wallpaper picker with built-in, own and gallery wallpapers and an editor, the agent's files, a look
inside its Computer, usage and cost, and the people who talk to the agent. Which of these does the
window show, and which stay on endue.ai?

## Decision Drivers

* The same parts as endue.ai's Studio, in the agent's window
* No billing figure and nobody else's name is read by the desk (`specs/platform/v0/README.md`)
* What spends the person's credits, or needs endue.ai's renderers, stays where it is made

## Considered Options

* Character, Wallpaper (built-in and Off), Outputs and Workspace in the inspector; Analytics and
  Relations open endue.ai
* All six in the inspector, the character studio and analytics included
* Leave them on endue.ai through the Agents app

## Decision Outcome

Chosen option: "four parts in the inspector, Analytics and Relations on endue.ai", because these
four show what the desk already reads or can change without spending or rendering anything, while
analytics counts billing and relations names other people.

* **Contract.** `specs/platform/v0`: `listArtifacts` answers each file's name, path, media type,
  size, description and times, read a page at a time for one agent; `putAgentTheme` replaces the
  theme (`v`, `accent`, `wallpaper`), endue sending the theme it read with only the wallpaper
  changed: one of the five built-in ones with the manifest endue.ai gives it, or none.
* **Bridge.** `studio-sheet.schema.json`: `studio.outputs.list` (the shell's alone: a file's name
  and description are the person's) and `studio.agents.wallpaper` (a built-in wallpaper or null).
* **Core.** A file without an id or a time it changed is left out; one without a name is named by
  its path or id. A theme endue AI does not keep yet refuses the change and says so.
* **Inspector.** `inspect/sheet-control.ts` and `sheet-view.ts`. Character: the face the agent
  uses, its name and description, and endue.ai's character studio to change it. Wallpaper: the one
  in force by name, the five built-in ones with endue.ai's words and Off, the current one marked;
  the person's own and the gallery's and the editor on endue.ai. Outputs: the files, most recently
  changed first, each with its kind, size and time, opening on endue.ai, a page more on asking.
  Workspace: the agent's workspaces, endue.ai's hint while it has none, and a look inside on
  endue.ai. Analytics and Relations open endue.ai's pages and close any part that was open.

### Consequences

* Good, because nothing on the board opens the Agents app's Studio for a part it does not have.
* Good, because the desk still reads no billing figure and nobody else's name.
* Bad, because making a character, the person's own and the gallery's wallpapers, apps
  (multi-file outputs), a workspace's files and processes, analytics and relations stay on
  endue.ai.
* Bad, because the desk writes endue.ai's manifest of a built-in wallpaper: a change to it on
  endue.ai is a change here too.

### Confirmation

`crates/desk-platform/tests/sheet.rs`, `crates/desk-platform/tests/contract.rs`,
`crates/desk-core/tests/studio/sheet.rs`, `packages/runtime/src/bridge/studio.test.ts`,
`packages/runtime/src/surface/endue/inspect-sheet.test.ts`, `desktop/desk/src/shell-studio.test.ts`,
and `packages/runtime/e2e/endue-sheet.spec.ts`.
