---
status: accepted
date: 2026-12-17
decision-makers: Team endue
---

# An agent's bubble shows its work and answers what it asks

Amends the bubble of [ADR 0796](0796-an-agents-answer-opens-in-place-folds-once-seen-and-takes-a-reply.md)
for the talk line's sends of
[ADR 0775](0775-a-thread-stays-in-sight-the-talk-line-sends-to-agents-and-windows-glow-in-whose-colour.md),
with the questions of [ADR 0729](0729-an-endue-agents-question-is-answered-in-its-window.md) and
Eris's questions of [ADR 0621](0621-eris-asks-for-approvals-and-the-person-answers-in-words.md).

## Context and Problem Statement

A line the talk line sent to an agent showed nothing beside its face until the agent ended: only
the star on its face while it worked, however long that took, and no way to stop it there. When
an endue agent stopped on a question, the bubble said it asked, and answering meant opening its
window, even for a yes or one of two choices.

## Decision Drivers

* While an agent works, the person sees that it does and on what, and can stop it
* A question with a few answers is answered where it shows
* What the bubble shows changes calmly, and a button never moves from under the pointer

## Considered Options

* A working bubble with Stop, and the question's answers on the bubble
* Keep the star while it works and open the window for every question

## Decision Outcome

Chosen option: "A working bubble with Stop, and the question's answers on the bubble", the two
mockups the person picked with those of ADR 0796.

* While an agent works on a line the talk line sent it, its bubble shows the line ("↳ …"), a
  "working" chip with how long it has worked (read each second), the tools it used (an endue
  agent's tool groups with their calls, at most three and "+N"; a local agent's count) and the line
  it is writing now, in italics, changed at most once a second. An endue agent's text and work
  reach the desk's state at most once a second too (`talk-follow.ts`).
* Stop ends the run: a local agent's through `desk.agents.stop`, an endue agent's through
  `studio.chat.stop` once its run started. The bubble goes with it; the person ended it.
* Work going on is not an answer: no dot, here or in the agent bar. Seen and left, it folds to its
  chip like an answer; each round of work and of asking is its own answer to see or put away.
* What an endue agent asks comes with its card's answers: an approval's two buttons (never
  "always", which its window asks) or a choice of one with at most four options, the recommended
  one first in weight; "Answer in my words…" where words answer it (a text question, a choice),
  which sends the talk line to the agent and answers with the line typed. An answer leaves through
  `studio.chat.answer`, the bubble shows the run it resumes as the line's own, and an answer that
  could not leave keeps the question with why. Any other card is answered in the window.
* Its face has the waiting ring while it asks.
* Eris asks it too, when her manner lets her (`eris/asks.ts`): an approval takes a yes or a no, a
  choice an option's name said whole or other words. The bubble then says it can be said to her.
  The first answer wins: answered on the bubble, in words, or in the agent's window (a run of the
  conversation starts), or put away, she no longer asks it.
* A bubble with buttons in it opens in place without changing what is above them: only its
  actions appear below, so Stop and the answers stay under the pointer.
* The bubble's own buttons (Open in window, Reply, Copy, Stop, answer in my words, put away) show
  an icon alone, named in their tooltip and to a screen reader, so the answer is what reads; the
  answers an agent offers keep their words.

### Consequences

* Good, because long work shows that it goes on, and a wrong line is stopped from the desk.
* Good, because an approval or a short choice no longer needs the agent's window.
* Bad, because a bubble stays over the windows while the agent works, until put away or folded.
* Bad, because a question with steps, several choices, a plan or a card of endue.ai's own still
  opens the window, and an approval answered on the bubble cannot be kept for the agent.

### Confirmation

`packages/runtime/src/system/answer-gist.test.ts`; `packages/runtime/src/shell/talk-act.test.ts`,
`talk-asks.test.ts`, `talk-send.test.ts`, `agent-said.test.ts`, `agent-said-work.test.ts`,
`agent-ref.test.ts`; `packages/runtime/e2e/agent-said-work.spec.ts`.
