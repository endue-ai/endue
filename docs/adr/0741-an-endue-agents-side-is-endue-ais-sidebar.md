---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# An endue agent's side is endue.ai's sidebar

Continues [ADR 0411](0411-an-agents-window-is-its-conversation.md) (an agent's window is its
conversation) and [ADR 0740](0740-files-go-with-a-line-to-an-endue-agent.md) (files go with a line
to an endue agent).

## Context and Problem Statement

endue.ai's sidebar for an agent has a New chat button, the Routines and Outputs tiles, and three
tabs. Chat holds "Needs you", Running, Topics, Pinned, Recent and the folded Archive; Channels holds
what came in from outside (paired channels, endue Live visitors, the API, MCP); Resources holds the
agent's connectors and devices. A topic is made there by its name, and a row's menu pins a
conversation or puts it away. The side of the desk's window for the same agent showed the person's
50 newest conversations from the store, Topics, and a Home tab with the two lists. The same agent
looked different in the two places, and what came in from outside or was put away was not there at
all. How does the desk's side read and change the same lists?

## Decision Drivers

* The same agent shows the same lists in the desk as on endue.ai, read with endue.ai's filters
* The token stays in the core; only the person's own act changes a topic or a conversation
* An older host, which reads no sections, still shows a side

## Considered Options

* The core reads each section with endue.ai's filters; the side draws them as endue.ai's sidebar
* The page filters the store's 50 newest conversations
* Keep the side as it was and send the person to endue.ai

## Decision Outcome

Chosen option: "the core reads each section", because the store's newest 50 never hold what was put
away or what came in from outside, and filtering them would split from endue.ai's answer.

* **Contract.** `specs/platform/v0`: `listConversations` takes `pinned`, `status=archived`,
  `topic=none`, `exclude_origin=routine`, `source` and `via`, and a row says where it came in from
  (`metadata.source`, `metadata.via`, `metadata.channel`); `createTopic`
  (`POST /api/v1/ai/agents/{id}/topics`); `updateConversation` takes `pinned` or `status`.
* **Bridge.** `studio.conversations.list` takes `section` with `agentId`: `running`, `pinned`,
  `recent` (outside topics and routines), `archived`, `channel`, `live`, `api` (not over MCP) and
  `mcp`; a conversation carries `source` and `channel`. `studio.topics.create` makes a topic by its
  name (1 to 80 characters) and `studio.conversations.update` changes one thing: `pinned` or
  `archived`. Both are the shell's alone.
* **Side.** `thread/side-lists.ts` reads Chat's sections when the window opens, the archive when it
  unfolds, and the outside ones when Channels is first shown, and reads them again when the agent's
  conversations change in the store, after a pin or an archive, and on the focus after five
  minutes. `thread/side-view.ts` draws the tiles (the routines that are on, "1 failed" when one's
  last run failed; the outputs made) and the tabs; `thread/side-tabs.ts` draws each tab as
  endue.ai's: Recent leaves out the pinned, what waits and what came in from outside; Channels
  groups by channel; Resources lists connectors and devices and turns the window to Studio. A row's
  "⋯" pins it or puts it away; "+" by Topics names a topic in place and unfolds it when made.

### Consequences

* Good, because the same agent's lists match on the desk and on endue.ai, and the archive and the
  conversations from outside are on the desk at last.
* Bad, because the side now reads four lists when it opens and four more for Channels; each is one
  page of 20, and nothing more is read until something changes.
* Bad, because a row moves only after endue AI answers the change; there is no optimistic move.

### Confirmation

`crates/desk-platform/tests/side_lists.rs`, `crates/desk-core/tests/studio/side_lists.rs`,
`packages/runtime/src/surface/endue/side-sections.test.ts`, and
`packages/runtime/e2e/endue-side.spec.ts`.
