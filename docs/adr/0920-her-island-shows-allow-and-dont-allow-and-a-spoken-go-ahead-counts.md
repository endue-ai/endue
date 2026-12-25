---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# Her island shows Allow and Don't allow, and a spoken go-ahead counts

Amends [ADR 0621](0621-eris-asks-for-approvals-and-the-person-answers-in-words.md) (no button
where Eris asks) and [ADR 0725](0725-her-question-waits-on-the-talk-line-until-it-is-answered.md)
(her question waits on the talk line, answered in words).

## Context and Problem Statement

When an agent's call waited for the person's yes, her island said the question and "waiting for
your answer", and nothing on it answered: the person had to find the desk, open the talk line and
type "yes". Over another app that is several steps for one word. A spoken answer counted only in
the ten seconds after she asked, so "진행해" said a minute later went to her as a new errand and
the call kept waiting.

## Decision Drivers

* The person answers where the question is, in one press
* One way an answer is read: the presses, the typed words and the spoken ones go through the same
  queue, so tier 3's number, the voice check and the counters are unchanged
* The same two words as the permission prompt: Allow, and Don't allow
* A plain "yes" overheard long after the question still answers nothing

## Considered Options

* Allow and Don't allow on the island, each typing the answer for the person
* The buttons calling the approval directly
* No buttons; a louder question instead

## Decision Outcome

Chosen option: "Allow and Don't allow on the island, each typing the answer for the person",
because the press then is the same answer as a typed one, held to every rule a typed one is.

* While a question is in front, every view of the island carries `answers` (its id and the two
  words in the desk's language) and the island stays down with Allow, then Don't allow, under it.
  At rest it says the question itself in place of "a question waits". A task's input that wants
  words shows no buttons.
* A press sends `hud_answer {id, yes}`. The runtime types the answer for the person only while that
  question is still in front: her yes word, a tier 3 question's number, or her no word. A press on
  a question that left the front types nothing.
* Going ahead said by name ("진행해", "계속해", "허용", "proceed", "continue", "vas-y", "weiter",
  "続けて", "继续") is a yes. Past the answer window it still answers the question in front; a plain
  "응" or "yes" does not. A not before or after it ("허용 안 함", "don't allow", "許可しない") is a
  no. A noun of it in a longer line ("진행 상황 알려줘") is no answer.

### Consequences

* Good, because answering takes one press over any app, or one spoken word at any time.
* Bad, because the island shows a button that ADR 0621 kept out; it answers only through her queue.

## More Information

Code: `packages/runtime/src/eris/ask-press.ts`, `ask-answer.ts`, `ask-mount.ts`, `hud.ts`,
`hud-mount.ts`; `apps/eris/ui/hud-reply.js`; `desktop/desk/shell/src/eris_hud/answer.rs`;
`crates/desk-web/src/sender/hud.rs`. Tests: `eris/ask-press.test.ts`, `eris/ask-answer.test.ts`,
`eris/asks.test.ts`, `eris/hud-answers.test.ts`, `apps/eris/tests/hud-island-listen.test.ts`.
