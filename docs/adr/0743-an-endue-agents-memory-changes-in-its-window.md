---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# An endue agent's memory changes in its window

Continues [ADR 0742](0742-an-endue-agents-studio-changes-in-its-window.md) (an endue agent's
Studio changes in its window).

## Context and Problem Statement

endue.ai's Memory panel lists what an agent remembers beyond a conversation, grouped as
commitments, knowledge (facts and rules), a log and the archived, and lets the person add a memory,
change one, pin it, put it away or delete it, and move a promise on. The desk's board only counted
an agent's memories and rules; pressing Memory opened the Agents app, which does not show them.
How does the desk read and change an agent's memory, given that its words are the person's?

## Decision Drivers

* The same memory panel as endue.ai, in the agent's window (ADR 0742)
* A memory's words are read and changed only by the person's own act: no app or agent reads them
  through the bridge
* The token stays in the core; the board's counts follow a change

## Considered Options

* `studio.memories.*` for the shell alone, the inspector's Memory part
* The same methods for every caller holding `studio:manage`
* Open endue.ai's Memory page in the browser

## Decision Outcome

Chosen option: "`studio.memories.*` for the shell alone", because a memory holds what the agent
learned about the person; the Agents app and Eris have no need to read it through the bridge.

* **Contract.** `specs/platform/v0`: `listAgentMemories` takes `category` and `q` and its rows carry
  their words, key, scope, status, pin, source and times; `createAgentMemory` (scope `agent`, a key
  for a fact or a rule), `updateAgentMemory` (words, pin or archive), `deleteAgentMemory`,
  `transitionAgentMemory`.
* **Bridge.** `studio-memory.schema.json`: `studio.memories.list` (a page, matching `query`),
  `.create`, `.update` (exactly one of text, pinned, archived), `.remove` and `.transition`; each
  refuses any caller but the shell.
* **Inspector.** `inspect/memory-control.ts` and `memory-view.ts`: the count and "+ Add", a search
  that reads endue AI's matches once the person stops typing, the add form (type with endue.ai's
  hints, a key for a fact or a rule, content, pinned), and endue.ai's groups: Commitments with their
  status and Advance or Complete, Knowledge with the pinned first, Log (the newest three, the rest
  folded) and Archived (folded). A row pins, edits in place, puts away, comes back, or is deleted
  after asking. After each change the page and the agent's facets are read again, so the board's
  count follows.

### Consequences

* Good, because the person sees and corrects what an agent remembers without leaving its window.
* Bad, because memories about one person, a space, a project or a topic, a memory's history and
  Dream's summaries stay on endue.ai.
* Bad, because one page of 100 is read; an agent with more shows its newest 100, and the search
  finds the rest.

### Confirmation

`crates/desk-platform/tests/memories.rs`, `crates/desk-core/tests/studio/memories.rs`,
`packages/runtime/src/surface/endue/inspect-memory.test.ts`,
`desktop/desk/src/shell-studio.test.ts`, and `packages/runtime/e2e/endue-memory.spec.ts`.
