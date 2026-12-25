---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# An endue agent's conversation is searched and pinned in its window

Continues [ADR 0411](0411-an-agents-window-is-its-conversation.md) (the agent's window as its
conversation) and [ADR 0749](0749-an-endue-agent-starts-from-a-goal-in-the-agents-app.md).

## Context and Problem Statement

endue.ai's conversation has a find bar (⌘F) that counts every match in the whole conversation and
moves to each, and pins: a message pinned from its action bar, a mark on it, and the
conversation's pins in a list. The desk's window holds only the pages it has read, newest first,
and neither finds nor pins. How does it find a match it has not read yet, and keep pins where
endue.ai keeps them?

## Decision Drivers

* The same find bar and pins as endue.ai, in the agent's window
* The count is the whole conversation's, not the pages held
* Pins are endue AI's, so endue.ai and the desk show the same ones

## Considered Options

* endue AI searches the conversation; the window reads older pages until a match is held; pins are
  read and written on endue AI
* Search only the pages held
* Leave find and pins on endue.ai

## Decision Outcome

Chosen option: "endue AI searches; older pages are read until the match is held", because only
endue AI can count a conversation the window has not read, and reading older pages is the window's
own way to reach earlier messages.

* **Contract.** `specs/platform/v0`: `searchConversationMessages` (with `conversation_id` and
  `collapse=false`: every match, 200 at most, in reading order, with its message, a snippet and
  where the words fall in it), `pinMessage`, `unpinMessage` and `listConversationPins`; a message
  row carries `pinned_at`.
* **Bridge.** `studio-messages.schema.json`: `studio.messages.find` (2 to 64 characters),
  `studio.messages.pin` and `studio.messages.pins`; `StudioMessage.pinnedAt`.
* **Window.** `thread/tools.ts`: the head's Find and Pinned buttons (with the pins' count), and
  Ctrl or ⌘ F while the window has the focus. The bar asks endue AI a quarter second after typing
  rests, counts the matches (`3 / 12`, `+` when the list was cut), shows the current match's
  snippet with its words marked, and moves to each with next, previous and Enter: the window reads
  older pages (ten at most) until the match's row is held, then scrolls to it and marks it. Each
  message has a pin beside its time and a Pinned mark; the pins list shows who said it, its first
  words (or that a rewind removed it) and when it was pinned, with Go to message and Unpin.
  `thread/head.ts` takes the head and the new chat's card out of `agent.ts`.

### Consequences

* Good, because a match anywhere in the conversation is counted and reached.
* Good, because a pin made in the desk shows on endue.ai, and the other way round.
* Bad, because a match more than ten pages back is counted but not reached.
* Bad, because a topic's pins and pinned threads, and finding across conversations, stay on
  endue.ai.

### Confirmation

`crates/desk-platform/tests/find.rs`, `crates/desk-core/tests/studio/find.rs`,
`packages/runtime/src/surface/endue/thread/tools.test.ts`, `desktop/desk/src/shell-studio.test.ts`,
and `packages/runtime/e2e/endue-find.spec.ts`.
