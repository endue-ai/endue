---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# Files go with a line to an endue agent

Continues [ADR 0730](0730-an-endue-agents-composer-sets-a-requests-conditions.md) (the composer
sets a request's conditions) and [ADR 0485](0485-eris-reads-what-the-person-hands-her.md) (Eris reads
what the person hands her).

## Context and Problem Statement

endue.ai's composer takes files: it uploads each one to the person's media and sends the media's
ids with the line, and the agent reads them. In the desk's window of the same agent a person could
not hand it a file. How does a file go from the desk to an endue agent, and who reads it?

## Decision Drivers

* The same result as endue.ai: the agent gets the person's media by id
* The desk's ways of handing over a file stay the same as Eris's (pick, drop, paste)
* Only the person's own act hands a file by its path; no app or agent reads a path through this
* The token stays in the core

## Considered Options

* The core uploads each file to endue AI's media, then sends the line with the ids
* The page uploads the files itself
* Send the files' contents in the line's words

## Decision Outcome

Chosen option: "the core uploads, then sends", because the token stays in the core, a file by path
never passes through the page, and the line goes as endue.ai sends it. Pasting contents into the
words would lose the file for the agent.

* **Contract.** `specs/platform/v0`: `uploadMedia` (`POST /api/v1/media`, the raw bytes with their
  media type and `x-filename`, `x-agent-id`, `x-topic-id`; endue AI's limit of 50 MiB), the turn's
  `attachments` (ids), and a row's `metadata.attachments`, which the desk counts.
* **Bridge.** `studio.chat.send` takes `attachments` as `brain.say` does: by path, which the core
  reads (the shell only), or as bytes (5 MiB at most). The core uploads each before it starts a
  conversation or a run, so a refused or failed file starts nothing. A message says how many files
  the person's line carried (`StudioMessage.attachments`).
* **Composer.** `thread/attach.ts`: "Attach a file" in the "+" menu picks one with the desk's picker
  (by path); a drop on the composer or a paste into its field adds the files as bytes, naming one
  too large to paste. Chips with a × sit above the field, ten at most; Send takes them and a failed
  send gives them back. The person's sent message shows "2 attached".

### Consequences

* Good, because an endue agent reads the desk's files as it reads endue.ai's.
* Bad, because a message read again shows how many files it carried, not their names: endue AI
  keeps only the ids there.
* Bad, because a large file holds the send until it is uploaded; there is no progress bar yet.

### Confirmation

`crates/desk-platform/tests/media.rs`, `crates/desk-core/tests/studio/attach.rs`,
`packages/runtime/src/surface/endue/thread/attach.test.ts`, and
`packages/runtime/e2e/endue-attach.spec.ts`.
