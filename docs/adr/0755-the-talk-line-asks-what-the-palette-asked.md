---
status: accepted
date: 2026-12-14
decision-makers: Team endue
---

# The talk line asks what the palette asked

Continues [ADR 0732](0732-the-talk-line-searches-the-desk.md) (the talk line is where the desk is
searched). Amends [ADR 0621](0621-eris-asks-for-approvals-and-the-person-answers-in-words.md) and
[ADR 0725](0725-her-question-waits-on-the-talk-line-until-it-is-answered.md) (no answer on a
press).

## Context and Problem Statement

After ADR 0732 the person searched on the talk line, but three kinds of question still opened the
palette's overlay over the desk: one of many (`desk.palette.pick`, which the desk, its policies and
apps ask for, such as "Counter has unsaved changes"), the values a command needs before it runs,
and, apart from both, Eris's question, whose answers the card over the line only named. The person
chose one place: suggestions and choices are picked in the line's list. How does each kind of
question reach the line, and what keeps an answer to Eris from being given by accident?

## Decision Drivers

* One place to answer: the line, its list under what is asked
* Every caller of `desk.palette.pick` is unchanged
* The palette's overlay still asks where the line cannot (under a dialog, outside the desk)
* An answer to Eris is still words she reads; what cannot be undone still needs the number typed
* Nothing Enter does on an empty line answers anything

## Considered Options

* The palette hands a pick to the line, and the line asks a command's values itself
* Every caller asks the line directly (`desk.shell.pick` in place of `desk.palette.pick`)
* Draw the palette's overlay as the line's tray

## Decision Outcome

Chosen option: "the palette hands a pick to the line", because no caller changes, and the palette
keeps its overlay for where the line cannot ask.

* **One of many** (`shell/talk-question.ts`): `desk.palette.pick` runs `desk.shell.pick` when the
  desk has it. The line opens, its list headed by the title (or "Pick one"), the items as rows
  narrowed by what is typed, the first chosen; a question that takes free text offers what was
  typed first. Enter answers; Escape, or the line folding, cancels (`cancelled`); a second question
  takes the first one's place. What the line held before comes back after. Under a dialog, or while
  an app holds the bottom edge, the line answers `{ declined: true }` and the overlay asks.
* **A command's values** (`shell/talk-args.ts`, as the palette asked them): a command the list
  offers that needs values (`CommandInfo.needs`, its `argsSchema` now kept) asks each on the line,
  under "<command> · <value>": the listed values as rows, otherwise free text named by its value.
  A value that does not read as its type is asked again, saying why. Escape steps back one value,
  then out. The last value runs the command. `desk.palette.ask` goes.
* **Her question** (ADR 0725): on the empty line, its answers are rows: Yes, For this conversation
  where the call offers it, No, Later. Picked, the answer's words go as the line, so her question
  queue reads them as any typed answer, and they count as such. None is chosen until an arrow moves
  to one: Enter on the empty line answers nothing. A tier 3 question's number is never a row; it is
  read off the screen and typed or said. A task's question takes the person's own words and offers
  no rows. A typed line is still the answer and lists nothing. The card does not say the answers
  while they are rows.
* **The field** says how to answer while the line asks ("Pick one, or type to narrow", a value's
  name), and what it said before after.

### Consequences

* Good, because every question of the desk is answered where the person types, with the keys the
  list already has.
* Good, because the safeguards of ADR 0621 hold: the answer is words, the number is typed.
* Bad, because a row now answers Eris's tier 2 question on a press, which ADR 0621 kept to words.
* Bad, because a pick while a dialog is open still shows the palette's overlay: two looks for one
  question.
* Neutral: the palette window's own command list and its args stay for the global window.

### Confirmation

`packages/runtime/src/shell/{talk-question,talk-args,talk-find}.test.ts`,
`apps/palette/tests/{talk-line,selection}.test.ts`, and painted in
`packages/runtime/e2e/{talk-question,shell-unsaved,viewers-empty}.spec.ts`.
