---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# An endue agent's question is answered in its window

Continues [ADR 0411](0411-an-agents-window-is-its-conversation.md) (an agent's window is its
conversation). Different from [ADR 0641](0641-an-agents-approval-card-has-three-answers-and-no-lasting-one.md),
which is the desk's own approval of the desk's own agents.

## Context and Problem Statement

An endue AI agent opened on the desk is the same agent, with the same conversations, that endue.ai
shows. When its run stops on a question for the person (a choice, a text answer, a choice in steps,
an approval of a tool call before it sends, deletes or writes, a plan to approve), endue.ai shows a
card and the person answers it there. The desk's window said "Answer it on endue.ai." and stopped:
the person had to leave the desk for the browser to go on with a conversation they started on the
desk. The desk should use the agent the way endue.ai does. What does the window show, what crosses
the bridge, and who may answer?

## Decision Drivers

* The same question looks and answers the same on the desk and on endue.ai (endue.ai is the
  reference, its words included)
* Only what a card shows crosses the bridge (ADR 0411): no tool argument, device or reasoning
* The person's own act in the window asks nothing; no app or agent answers for them
* A card endue.ai draws in a way of its own must not be half drawn

## Considered Options

* The window draws endue.ai's card and sends endue.ai's answer (`interaction_response`)
* The window keeps sending the person to endue.ai
* The person answers by typing in the composer, which endue AI records as an answer

## Decision Outcome

Chosen option: "the window draws endue.ai's card and sends endue.ai's answer", because it keeps the
person on the desk and answers exactly as endue.ai does. Typing in the composer already works, but
loses the options, the approval's two values and "Always allow".

* **Contract.** `specs/platform/v0` names the `interaction` event's payload (`InteractionPayload`:
  the question, why, options, the recommended one, a choice of several, steps, an approval's
  `approve_value` and `safe_value` and its `remember_scopes`, a plan), a message row's `interaction`
  with its `answered`, and the run request's `interaction_response` (exactly one of `selected`,
  `selected_values`, `selections`; `remember: agent`). A device, a judgement's reasons and a tool's
  arguments stay unread.
* **Client.** `desk-platform` reads a question into `Question` (`question.rs`): choice, text,
  approval, plan, or `elsewhere` for a payload with any of `connect`, `skills`, `browser_login`,
  `vault_login`, `self_config`, `space_change`, `delegation`, `secretary_notice`, `agent_proposal`,
  `agent_confirm`, `skill_import`, a rank order, or no options. `answer_turn` sends the answer on the
  conversation's run endpoint and reads the run it resumes like a sent line.
* **Bridge.** `StudioQuestion` rides on the `needsInput` event and on the message that asked;
  `studio.chat.answer` takes the answer from the shell alone (`desk` caller, as `studio.chat.send`),
  with its own message id so a repeated answer is safe. `always` is taken only with a value.
* **Window.** `thread/ask.ts` and `ask-view.ts` draw endue.ai's card: a row of buttons for a short
  choice of one (the recommended one filled), a numbered list otherwise, toggles and Send for a
  choice of several, one step at a time with Back, a text field, an approval's go-ahead, "Always
  allow for this agent" where offered and its safe answer filled, a plan's goal, steps and note.
  Every card but an approval offers "Type your own" and "Decide for me", which sends endue.ai's own
  sentence. An answered card folds to the question and the answer, or "Answered directly". An
  `elsewhere` card keeps the line that opens endue.ai.
* **Words.** The window's side, its Studio board and the Agents app use endue.ai's names in the
  languages endue.ai has: routines are "예약"/"Routines", traits "트레이트"/"Trait", devices
  "디바이스", built-in tools "내장 툴", the wallpaper "배경", the profile "프로필", a new chat "새 채팅".

### Consequences

* Good, because a conversation the person started on the desk goes on on the desk.
* Good, because an approval and its record stay on endue AI, as endue.ai keeps them: the desk does
  not grant anything of its own here.
* Bad, because the special cards (connect an app, a sign-in, a settings or space change) still need
  endue.ai until the desk draws them.
* Bad, because the contract now names more of the payload; endue AI must keep those fields as named.

### Confirmation

`crates/desk-platform/tests/question.rs`, `crates/desk-core/tests/studio/answer.rs`,
`packages/runtime/src/surface/endue/thread/ask.test.ts` and `ask-view.test.ts`, and
`packages/runtime/e2e/endue-question.spec.ts` (an approval answered in the window, in dark and
light).
