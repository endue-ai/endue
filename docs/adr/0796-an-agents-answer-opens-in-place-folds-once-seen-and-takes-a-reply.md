---
status: accepted
date: 2026-12-17
decision-makers: Team endue
---

# An agent's answer opens in place, folds once seen, and takes a reply

Amends the bubble of [ADR 0770](0770-her-threads-find-their-target-and-she-hears-while-she-works.md)
and [ADR 0793](0793-an-agents-press-opens-no-window-and-its-answer-reads-whole.md), with the talk
line's sends of
[ADR 0775](0775-a-thread-stays-in-sight-the-talk-line-sends-to-agents-and-windows-glow-in-whose-colour.md).

## Context and Problem Statement

The bubble beside an agent's floating face showed the first line of its answer, often a lead-in
such as "Sure, let me look." Reading the rest, answering a question it asked or saying the next
thing meant opening its window, and a line from the talk line to a local agent always started a
new session. Read or not, the bubble stayed whole until the next line, over the windows, one per
agent, and nothing told which answers were new.

## Decision Drivers

* Most answers are read and followed up where they show, without a window
* An answer not seen yet is marked; one seen gets out of the way
* A press on the bubble still opens the window (ADR 0793)

## Considered Options

* Open in place, fold once seen, reply from the bubble
* Keep the bubble as it was and open the window for everything

## Decision Outcome

Chosen option: "Open in place, fold once seen, reply from the bubble", which the person picked
from six mockups together with a working bubble and answers to questions (a following change).

* The line a bubble shows is the first that says something (`system/answer-gist.ts`): a heading,
  a line ending in a colon and a short acknowledgement are lead-ins, and code and tables are never
  the gist; an answer that is all lead-in keeps its first line. Her task rows use the same line.
* The bubble has a chip for how it ended, then how long ago it came and how long it took ("just
  now · 42.0 s", read again each half minute), then that line, and points at the face.
* Under the pointer (150 ms) or keyboard focus it opens in place: the whole answer as kept (a
  talk-line answer's text, a local run's), paragraphs, lists and code in their shape, as text
  only, with Open in window, Reply and Copy, and a button that puts it away.
* An answer not seen yet has a dot on the bubble and on the agent's avatar in the agent bar. Once
  it opened in place, or was pressed, it is seen (`agentSaidMarks`, per agent, for that answer
  only); 4 s after the pointer leaves, a seen bubble folds to its chip. Put away, it hides until
  the agent's next answer.
* Reply sends the talk line to that agent, open with the caret in it, with a chip "Following up:"
  and the answer's line. That line goes where the answer is: the local agent's session
  (`desk.agents.ask` with its `sessionId`) or the endue agent's conversation, and the chip goes
  with that one line.

### Consequences

* Good, because short answers are read, copied and followed up without a window.
* Good, because many agents' answers no longer cover the desk once seen, and new ones are marked.
* Bad, because an opened bubble is larger and covers more of the window under it while it is open.
* Bad, because an answer Eris's task brought keeps only its line, so it opens in place with that
  line and the actions, not the whole answer.

### Confirmation

`packages/runtime/src/system/answer-gist.test.ts`; `packages/runtime/src/shell/agent-said.test.ts`,
`agent-said-bubble.test.ts`, `said-text.test.ts`, `talk-send.test.ts`, `TalkChrome.test.ts`,
`SideBar.test.ts`; `packages/runtime/e2e/agent-said-open.spec.ts`.
