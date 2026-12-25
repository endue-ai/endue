---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# An endue agent's composer offers the / palette

Continues [ADR 0751](0751-an-endue-agents-conversation-is-rewound-in-its-window.md) and the
composer's conditions of [ADR 0730](0730-an-endue-agents-composer-sets-a-requests-conditions.md).

## Context and Problem Statement

endue.ai's composer opens a palette on `/`: its built-in commands (`/usage`, `/rename`) and the
agent's skill commands. A line that starts with a skill command's label is sent naming the tool
endue AI advertises for it (`invoked_tool`), so the run calls that command; the tool's name must be
exactly the one endue AI's tool mapper makes. The desk's composer sent such a line as plain words.
How does the window name the same tool, and which built-ins does it keep?

## Decision Drivers

* The same palette as endue.ai, in the agent's composer
* A named command is the tool endue AI advertises, byte for byte
* The desk reads no billing (`specs/platform/v0/README.md`)

## Considered Options

* The core makes the palette from the agent's resolved skills, naming tools as endue AI's mapper
  does; the window keeps `/rename` and leaves `/usage` out
* Send the label and let endue AI find the command
* Leave the palette on endue.ai

## Decision Outcome

Chosen option: "the core names the tools as endue AI's mapper does", because endue AI calls a
command only when the line names its advertised tool, and the mapper's rule is short and written
down (`listResolvedAgentSkills`).

* **Contract.** `specs/platform/v0`: `listResolvedAgentSkills`; a text turn's `invoked_tool`; a
  conversation's `title` in `updateConversation`.
* **Bridge.** `studio.skills.commands` answers the palette: each entry's label (`/skill`, or
  `/skill command` for each of several), its tool (none for a skill of instructions alone), its
  skill, what it does and whether it asks first. `studio.chat.send` takes `invokedTool`;
  `studio.conversations.update` takes `title`.
* **Core.** `desk-platform`'s `commands.rs` walks the skills in endue AI's order: each command's
  `{slug}__{command}` (a skill without commands claims `{slug}`), lowercased, other characters an
  underscore, `_` and `-` trimmed, 64 characters at most, a clash `_2`, `_3`. A line's tool is
  checked against that alphabet before it is sent.
* **Window.** `thread/palette.ts`: `/` at the start of the composer opens the palette over it,
  System (`/rename`) then Agent (the skills, read once); it narrows as the person types, closes once
  a whole label and a space are typed, and takes arrows, Enter or Tab, a click and Escape. A sent
  line names the tool of the longest label it starts with. `/rename <name>` renames the
  conversation without a run; `/rename` alone, or before there is a conversation, says what is
  needed.
* **Left out.** `/usage` reads tokens and credits; the picked-skill chip is behind endue.ai's
  flags.

### Consequences

* Good, because a skill command named in the desk runs as it does on endue.ai.
* Bad, because the tool names follow a rule endue AI keeps: a change to its mapper is a change here.
* Bad, because `/usage` and the picked-skill chip stay on endue.ai.

### Confirmation

`crates/desk-platform/tests/commands.rs`, `crates/desk-core/tests/studio/find.rs`,
`packages/runtime/src/surface/endue/thread/palette.test.ts`, `desktop/desk/src/shell-studio.test.ts`,
and `packages/runtime/e2e/endue-find.spec.ts`.
