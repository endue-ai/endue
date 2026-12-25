---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# Her question card on the talk line answers with a press

Amends [ADR 0725](0725-her-question-waits-on-the-talk-line-until-it-is-answered.md) (no button on
the card over the talk line); follows
[ADR 0920](0920-her-island-shows-allow-and-dont-allow-and-a-spoken-go-ahead-counts.md) (the same
buttons on her island).

## Context and Problem Statement

Over the talk line, "Eris asks" said the question and, under it in small text, the words she reads:
"응 · 아니 · 나중에". To answer, the person had to type or say one of them. Her island already shows
Allow and Don't allow for the same question (ADR 0920), and the person asked for the buttons to be
there at once wherever she asks.

## Decision Drivers

* One press answers her question wherever it shows
* The same words as the island and the permission prompt
* A press is held to every rule a typed answer is

## Considered Options

* Buttons in place of the words, each typing its answer for the person
* Buttons that call the approval directly
* The words as they were

## Decision Outcome

Chosen option: "buttons in place of the words, each typing its answer for the person", as on the
island, so tier 3's number, the voice check and the counters stay where they are.

* Under a question that takes a yes or a no: Allow (primary), Don't allow, "for this conversation"
  where the call offers it, and Later. A press types her yes word, the tier 3 number, her no word,
  "for this conversation" or "later" for the person, through `typeLine`, once.
* A press names the question it answers; one that left the front is answered by nothing.
* A question that takes the person's own words keeps its hint and shows no buttons.

### Consequences

* Good, because answering takes one press on the desk as over other apps.
* Bad, because a tier 3 call is allowed with one press instead of its number typed; agents cannot
  press the desk's own windows (ADR 0476), so the press is the person's.

## More Information

Code: `packages/runtime/src/shell/{talk-ask.ts,talk-ask.css}`, `packages/runtime/src/eris/ask-press.ts`,
`eris/messages/*`. Tests: `shell/talk-ask.test.ts`, `eris/ask-press.test.ts`.
