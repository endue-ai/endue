---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris asks for approvals, and the person answers in words

Amends [ADR 0078](0078-agents-irreversible-actions-wait-for-approval.md) (who shows an agent's
approval), [ADR 0500](0500-routines-run-on-this-computer-and-nobody-approves-for-an-empty-chair.md)
(how a held call is answered) and
[ADR 0641](0641-an-agents-approval-card-has-three-answers-and-no-lasting-one.md) (the card is now
opt-in). Keeps the tiers of [ADR 0444](0444-a-spoken-command-is-the-persons-own-act.md).
Amended by [ADR 0623](0623-spoken-approvals-take-the-cards-answers-and-not-her-own-voice.md): the
card's answers only, an answer window, and her own voice never answering.

## Context and Problem Statement

Everything that waits for the person's yes was answered with buttons: an agent's irreversible call on
the Permissions card, a routine's held call on its notice and in the Routines window, an endue AI
task that needs input in the turn card. Eris is meant to be the one the person talks to, so a yes
should be said or typed to her, not clicked (#1288, JV-17 of #1289). What does she ask, how is the
answer read, and what keeps a spoken yes from approving what the person did not mean?

## Decision Drivers

* No button where Eris asks; every answer goes through her, typed or said
* What cannot be taken back still needs the number on the screen (ADR 0444)
* Nobody approves for an empty chair (ADR 0500)
* A line that is no answer goes on to her unchanged
* Nothing new is stored; questions come back from the core after a restart

## Considered Options

* Keep the cards and let Eris also read them aloud
* One question queue in the runtime that Eris asks, answered by the next line the person says or types
* Ask in the brain's turn, as a tool the brain calls

## Decision Outcome

Chosen option: "one question queue in the runtime", because the runtime already hears every source
(`perm.approval`, `routines.changed`, the delegated tasks) and every line (the talk line, Hey Eris,
push to talk), and it works with no brain.

* **What she asks.** An agent's irreversible call (`perm.approval`, hers included), a routine's held
  call, and an endue AI task that needs input. A caller's permission request (`perm.prompt`) keeps
  its card: it decides what an app may reach, not an act.
* **One at a time.** Oldest first; a call of the turn the person is waiting on goes first, even while
  she thinks. Each is her caption, aloud while her voice is on, and on the HUD.
* **The answer** is the next line, read by `ask-answer.ts` in the six languages: yes, no, later (asked
  again after ten minutes), a change, or unclear (one short question back, once; the next unclear
  line goes on to her). A change is a line with a change word ("바꿔", "말고", "instead") or a yes/no
  followed by more words; only her own calls take one: the call is denied and the line becomes her
  next line. A task's question takes any line as the reply, sent into its conversation.
* **Tier 3.** A call whose command, title, control or preview sends, pays, publishes or deletes needs
  the two-digit number shown in her caption and on the HUD, said or typed; she never says it aloud. A
  yes alone gets "say the number" back. Sending counts as tier 3.
* **The empty chair.** The person is there for five minutes after their last key, press or line,
  and away while the desk is out of sight. While away nothing is asked; coming back, she says how
  many waited and asks the first.
* **No buttons.** The Permissions app shows no approval card unless its setting
  `endue.permissions.approval-cards` is on; its Review and the turn card's Review run
  `desk.eris.ask-now`. The routines notice and window mark a held call "Answer Eris". Speak-up no
  longer says held calls or tasks that need input: the question says them.
* **Counted.** Each call answered through her counts `approval.words`, or `approval.number` when a
  tier 3 yes is the number, for the quality counters (ADR 0666); "all of them" counts each call it
  answers. Later, an unclear line and a task's reply count nothing, nor do card answers.

### Consequences

* Good, because every approval reaches the person the same way, by voice or typed, from any app,
  with the number kept for what cannot be taken back.
* Good, because a line about something else never answers a question by accident.
* Bad, because a yes allows the call once: an agent that repeats a call in one conversation is asked
  again each time. The card's "for this conversation" stays with the setting on.
* Bad, because the reading is word lists, not a model: an answer phrased in an unusual way is
  unclear and asked again.

### Confirmation

`packages/runtime/src/eris/ask-*.test.ts` and `asks.test.ts` (answers, queue, tier 3, later, empty
chair, sources, counts), `apps/permissions/tests/eris-asks.test.ts`, `apps/routines/tests/app.test.ts`,
`packages/runtime/src/policies/routines.test.ts`, `packages/runtime/src/eris/speak-up.test.ts`.
By hand: an agent's push and a routine's held mail answered by voice, and the number for a send.
