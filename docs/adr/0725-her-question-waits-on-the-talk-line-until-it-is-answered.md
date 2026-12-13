---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# Her question waits on the talk line until it is answered

Continues [ADR 0621](0621-eris-asks-for-approvals-and-the-person-answers-in-words.md) (Eris asks for
approvals and the person answers in words) and
[ADR 0670](0670-eris-says-how-far-along-she-is-at-milestones.md) (her progress lines).

## Context and Problem Statement

Since ADR 0621, an agent's call that waits for approval is Eris's question: her caption, aloud while
her voice is on, and the HUD for 20 seconds. A question that is not answered at once is easily
missed. In one session her own browser click waited five minutes for a yes nobody saw: her card went
on saying "아직 하고 있어요 · 193초", the caption had moved on, and the call timed out at 300 s. The
next thing the person asked waited behind it, and the desk looked hung. Where does a question that
waits on the person stay in sight, and what does her card say meanwhile?

## Decision Drivers

* The person can tell at a glance that she waits for them, not that she works
* The answer still goes in words through her question queue (ADR 0621): no button answers a call
* The place to answer is where they already talk to her
* Nothing new is stored; a question that waits comes back from the core after a restart, as before

## Considered Options

* The talk line is the answer line: the question sits over it until answered
* Her turn card turns into the question, with answer buttons that type the words
* Raise the question step by step (caption, island, system notification) and skip it after a time

## Decision Outcome

Chosen option: "the talk line is the answer line", because it is where a typed or spoken line goes
already, it stays on the desk however long the question waits, and it keeps ADR 0621's rule that
no button answers a call. Turning the card into the question needs buttons and an exception to that
rule; raising and skipping is a bigger change of who decides, left for later.

* `eris/asks.ts`: `onFront` tells who listens each time the question in front, or the queue,
  changes; `put` and `clear` tell only these, so the queue's own listeners are as before.
* `shell/talk-ask.ts`: while a question is in front, a card the width of the talk line sits over it
  (under it when the line sits high): "Eris asks", the question with its number when it takes one
  and how many more wait, and the answers she reads, "Yes · No · For this conversation · Later"
  (for this conversation only where the call offers it; the number, no and later for tier 3; a
  task's input says the words go as they are). It is a live region, not a control.
* `shell/TalkChrome.ts`: the line takes the warning tone at its edge (`data-asking`), and its hint
  and field say "Answer by saying or typing it". The answer goes through `answerAsk` as any line.
* `eris/progress-board.ts`: while a question waits, her card's working line and the HUD say "답을
  기다리고 있어요" instead of the progress line (milestone lines were already held back).

### Consequences

* Good, because a question that waits is in sight on the desk until it is answered, and her card no
  longer says she works while she waits.
* Good, because answering is unchanged: typed or said, read by `ask-answer.ts`.
* Bad, because the card is on the desk only: with the desk out of sight the HUD and the island still
  show it for 20 seconds, then nothing until the person comes back.
* Neutral: what the call is about is not yet marked on screen (the link it would click); that and
  the stale "waiting" run left after a call times out are follow-ups.

### Confirmation

`packages/runtime/src/shell/talk-ask.test.ts` (shown, answered, tier 3 number, answers per kind),
`packages/runtime/src/eris/asks.test.ts` (`onFront`), `packages/runtime/src/eris/progress-board.test.ts`
(the waiting line). By hand: ask Eris to click a link in the browser and leave the approval unanswered.
