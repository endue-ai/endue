---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# An endue agent's documents change in its window

Continues [ADR 0743](0743-an-endue-agents-memory-changes-in-its-window.md) (its memory) and
[ADR 0745](0745-an-endue-agents-connectors-and-devices-change-in-its-window.md) (its connectors and
devices).

## Context and Problem Statement

endue.ai's Studio keeps an agent's documents (its personal knowledge): text the agent looks up and
cites when it answers, in the person's own private conversations. Each document has versions, is
indexed in the background, and is changed only at the version last read. The desk's window showed
nothing of them. How does the window read and change them, given that their text is the person's
and that endue AI refuses a change on a document that moved on?

## Decision Drivers

* The same Documents panel as endue.ai, in the agent's window
* A document's text is read and changed only by the person's own act (as a memory's, ADR 0743)
* A retry never adds a document twice; a change never overwrites one made meanwhile

## Considered Options

* `studio.knowledge.*` for the shell alone, the inspector's Documents part, text documents only
* Files, web addresses and imports as well, now
* Leave documents on endue.ai

## Decision Outcome

Chosen option: "`studio.knowledge.*` for the shell alone, text documents", because text is what
every account can add, while files, addresses and imports depend on endue AI's ingestion, which is
switched on per account.

* **Contract.** `specs/platform/v0`: the agent's collections (`listKnowledgeCollections`,
  `createKnowledgeCollection`), a collection's documents, `addKnowledgeText` (with an
  Idempotency-Key header), `replaceKnowledgeText`, `patchKnowledgeDocument`,
  `deleteKnowledgeDocument` (each with `expected_version`) and `getKnowledgeVersion`.
* **Bridge.** `studio-knowledge.schema.json`: `studio.knowledge.list`, `.add`, `.save`, `.update`
  (exactly one of enabled and archived), `.remove` and `.read`; each refuses any caller but the
  shell. A document carries its state as endue.ai shows it (searchable, processing, updating,
  stale, failed, excluded, archived) and its version for the next change; a change at an old
  version is `already_exists`.
* **Core.** The first collection is the agent's, as on endue.ai; adding the first document makes
  "My documents". Each add or save carries a fresh idempotency key, one per act of the person's.
* **Inspector.** The board's sheet has a Documents line after Memory. `inspect/knowledge-control.ts`
  and `knowledge-view.ts`: endue.ai's description and scope note, "Add document" (title and text,
  512 KB at most), and each document with its state and hint, version and time, "Use in answers",
  Source (the text, read only), Edit (a new version), Archive or Restore, and Delete after asking. A
  change that meets a document that moved on says so and reads the list again.

### Consequences

* Good, because the person sees and keeps what an agent cites without leaving its window.
* Bad, because files, web addresses, Notion and Drive imports, topics and further collections stay
  on endue.ai.
* Bad, because the board's line does not count the documents: the facets do not read them, so the
  inspector lists them when it opens.

### Confirmation

`crates/desk-platform/tests/knowledge.rs`, `crates/desk-core/tests/studio/knowledge.rs`,
`packages/runtime/src/surface/endue/inspect-knowledge.test.ts`,
`desktop/desk/src/shell-studio.test.ts`, and `packages/runtime/e2e/endue-knowledge.spec.ts`.
