---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# An endue agent's conversation is rewound in its window

Continues [ADR 0750](0750-an-endue-agents-conversation-is-searched-and-pinned-in-its-window.md).

## Context and Problem Statement

endue.ai lets the person rewind a conversation from a message: that message and every one after
it leave the conversation for good and drop out of later replies' context, and when the first is
the person's own, their words come back into the composer to be edited and sent again. endue AI
refuses while a run is in progress. The desk's window only grew. How does it rewind, given that
the step cannot be undone?

## Decision Drivers

* The same Rewind from here as endue.ai, in the agent's window
* Nothing goes without the person seeing how much and that it is for good
* A refusal says why; the conversation shown is endue AI's afterwards

## Considered Options

* Rewind from here on each message, asking in the window first, then reading the conversation again
* Rewind without asking, as an undoable step
* Leave rewind on endue.ai

## Decision Outcome

Chosen option: "ask in the window first, then read the conversation again", because endue AI keeps
no way back from a rewind, so the question is the only safeguard, as on endue.ai.

* **Contract.** `specs/platform/v0`: `rewindConversation` (an `msg_` id; 409 while a run is in
  progress, 404 for one already rewound, 501 where endue AI has no rewind).
* **Bridge.** `studio.messages.rewind` answers how many messages went.
* **Window.** `thread/rewind.ts`: each of the person's and the agent's messages has Rewind from here
  beside its pin, while no reply runs. It asks over the composer how many messages go (that one and
  the ones below it, counted from those held), that they cannot be brought back and leave later
  replies' context, and, when the first is the person's, that their words come back. Rewind reads
  the conversation again and gives the person's words back to an empty composer. A run elsewhere
  (`already_exists`) and a message already rewound (`not_found`, which reads the conversation
  again) say so in endue.ai's words; anything else says it could not rewind.
* **Mentions.** endue.ai's mentions name other agents in a space's channels; an agent's own
  conversation, which this window is, has no one else to name, so the window has none.

### Consequences

* Good, because a conversation is rewound where it is read, with endue.ai's warning.
* Bad, because the count is of the messages the window holds; endue AI's own count is said only
  after the rewind.

### Confirmation

`crates/desk-platform/tests/find.rs`, `crates/desk-core/tests/studio/find.rs`,
`packages/runtime/src/surface/endue/thread/rewind.test.ts`, `desktop/desk/src/shell-studio.test.ts`,
and `packages/runtime/e2e/endue-find.spec.ts`.
