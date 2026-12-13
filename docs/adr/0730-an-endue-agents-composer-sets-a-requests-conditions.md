---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# An endue agent's composer sets a request's conditions

Continues [ADR 0411](0411-an-agents-window-is-its-conversation.md) (an agent's window is its
conversation) and [ADR 0729](0729-an-endue-agents-question-is-answered-in-its-window.md) (its
questions are answered there).

## Context and Problem Statement

endue.ai's composer sets a request's conditions in a "⋯" panel: the model, where the agent works (a
computer or Chrome, and on which device), what to make (the output format) and when the agent asks
(the conversation's approval mode). A line sent from the desk went with the agent's defaults alone,
and a person who set "ask every time" on endue.ai could not see or change it on the desk. The desk
should use the agent the way endue.ai does. Which conditions does the desk's composer set, where do
they live, and what crosses the bridge?

## Decision Drivers

* The same names, choices and defaults as endue.ai's composer
* The approval mode belongs to the conversation on endue AI, so both places show the same one
* A line's conditions go with the person's own line; nothing else sets them
* Nothing new is stored on the desk

## Considered Options

* endue.ai's "⋯" panel in the composer, with the line of conditions that are not the default
* A row of chips under the field for every condition
* Leave conditions to endue.ai and Studio

## Decision Outcome

Chosen option: "endue.ai's ⋯ panel", because it is where endue.ai keeps them (ENDUE-1299) and it keeps
the desk's composer as small as it was. Chips for every condition crowd the field; leaving them to
endue.ai keeps the person going back and forth.

* **Contract.** `specs/platform/v0`: a text turn may carry `model`, `environment` (workspace,
  chrome), `device_id` and `output_format` (document, presentation, spreadsheet, app, word, pdf); a new
  conversation and `ConversationEnvelope` carry `approval_level` (ask, auto, allow_all);
  `updateConversation` changes it; `getAgentModels` lists the models the agent may use and its
  default.
* **Bridge.** `studio.chat.send` takes the line's conditions and, for a new chat, its approval level;
  `studio.conversations.read` answers the conversation's level; `studio.agents.models` lists the
  models; `studio.conversations.approval` changes the level, from the shell alone.
* **Composer.** `thread/conditions.ts` and `conditions-view.ts`: a "⋯" button opens a floating panel
  with the model (the agent's default marked), Computer or Chrome, the device of that kind ("Auto" or
  one of the agent's devices Studio read), the output format (Auto or one of six) and the approval mode
  with endue.ai's hints and its note. A line above the field names the conditions that are not the
  default ("Chrome · Slides · Ask every time"). The level changes on endue AI as it is chosen; a new chat
  keeps the choices but "Allow all", which never carries over (endue.ai's rule).

### Consequences

* Good, because a request from the desk can go to the same model, device and format as one from
  endue.ai, and the approval mode is the same one in both places.
* Bad, because a model shows by its short id until the desk reads endue AI's model catalog.
* Neutral: attachments come in a later step; reasoning effort is not set from the desk.

### Confirmation

`crates/desk-platform/tests/conditions.rs`, `crates/desk-core/tests/studio/conditions.rs`,
`packages/runtime/src/surface/endue/thread/conditions.test.ts` and `conditions-view.test.ts`, and
`packages/runtime/e2e/endue-conditions.spec.ts` (in dark and light).
