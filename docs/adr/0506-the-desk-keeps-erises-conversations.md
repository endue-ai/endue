---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# The desk keeps the conversations with Eris, recorded by the core from her turns

## Context and Problem Statement

Eris's turns lived in the brain's session and in the window that showed them. A restart, a new
session or another brain lost what was said, and the person could not find, go back to or remove a
past conversation (#1094, ED-21). Who records a conversation, where is it kept, and how does the
person go on in an old one when the brain no longer has its session?

## Decision Drivers

* Every brain is recorded the same way: endue AI, a local model, Claude Code, Codex
* What is kept is masked like the agent sessions the desk already indexes (ADR 0403)
* The person finds conversations where they find everything else: the palette and Knowledge
* Deleting and "Forget everything" remove a conversation from every place it is kept
* Going on in an old conversation never sends the brain a session it lost

## Considered Options

* The core records each `brain.say` turn from its `brain.turn` events into files of its own
* Each Eris face (window, orb) records what it shows
* The brain's own sessions are the record; the desk only lists them

## Decision Outcome

Chosen option: "the core records each turn", because only the core sees every turn of every brain
and every face, and the brains' own session stores differ per brain and are lost with a sign-out.

* **Store.** One JSON-lines file per conversation in `conversations/` in the desk's data folder,
  and `index.json` beside it with what a list needs (title from the first line, times, counts, the
  brain, the brain session it went on in) and which conversation is current.
* **Lines.** The person's line as they said it, each step (command, title, whether it worked), and
  Eris's answer or the error with the brain that answered. Text is masked by the agent-session
  rules (`desk_sessions::redact`) before it is written.
* **Methods.** `brain.conversations.list` (newest first, with a search over titles and lines),
  `get`, `resume`, `new`, `delete` and `export` (Markdown or JSON), all under `brain:converse`.
* **Resume.** When the chosen brain is the one that held the conversation's session and still has
  it, the next turn goes on in that session (`continued: true`). Otherwise the next turn opens a
  new session whose first message carries the conversation's last lines as a summary; the line is
  kept as the person said it.
* **Index.** Each conversation is one `record` item of the agent-session schema, agent `eris`,
  source `desk.conversations/default`, so `data.query` and the palette find it.
* **Removal.** `delete` removes the file and its index item together; memory's "Forget
  everything" removes every conversation; the Eris setting `conversations.keep-days` (0 keeps
  them until deleted) prunes older ones.

### Consequences

* Good, because a conversation outlives the brain session, a restart and a change of brain.
* Good, because one record serves the window, the orb, the palette and Knowledge.
* Bad, because a resumed conversation on a new session knows only its summary, not every line.
* Bad, because a turn's answer is recorded a moment after its `completed` event, on a thread of
  its own; a reader right after the event may not see it yet.

### Confirmation

`crates/desk-core/tests/conversations.rs` covers recording, listing, search, both kinds of resume,
new, delete, forget, retention, the index items and export. The window and both Eris faces reading
the store, and an end-to-end restart, follow in #1156.

## More Information

ADR 0096 (Eris's memory), ADR 0403 (agent sessions in the index), ADR 0464 (approval levels).
