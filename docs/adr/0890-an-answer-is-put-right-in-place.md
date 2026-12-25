---
status: accepted
date: 2026-12-22
decision-makers: Team endue
---

# An answer is put right in place: a bad part is left out, and a change touches one part

## Context and Problem Statement

A card of composed parts (ADR 0875) was all or nothing. One part her brain got wrong (a stat with
no value, a formula that names nothing) refused the whole card, and the answer cost another turn.
A change to an answer ("make that a table", "add next week") was a new card: a new answer behind
a new dot, with the boxes the person had ticked and the slider they had moved (ADR 0889) gone.
And an answer whose parts changed was drawn whole again: as her words came, every 80 ms, each
part was a new element. How is an answer put right without being made again?

## Decision Drivers

* A part that is wrong costs that part, not the answer and not a turn
* What the person did in an answer stays when another part of it changes
* A part that did not change is not drawn again: no flicker, no lost focus
* The brain is told what was left out and where, in words it can act on
* No change to `specs/`

## Considered Options

* Read the parts one by one, change an answer by its parts' places, draw only the parts that differ
* Keep refusing the whole card, and write better refusals
* A patch language over the whole card (paths, operations)

## Decision Outcome

Chosen option: "read the parts one by one, change by place, draw what differs", because each of
the three removes a reason an answer was made twice, with nothing new for the person to learn.

* **A part that does not read is left out** (`eris-answer/loose.ts`). `desk.eris.card`'s `blocks`
  are read one by one; the ones that read are the answer. A part whose formula or name does not
  hold with the others goes too, and the rest is looked at again. The command answers with the
  parts it shows, in order, and `dropped: [{ at: "blocks[2]", why }]`. It still refuses when no
  part reads, when `blocks` is no list of 1 to 12, and a template's data, which is small.
* **`desk.eris.card.update`** `{ answer?, title?, set?: [{ index, block }], remove?: [index],
  append?: [block] }` changes the answer in her place (or the one at `answer`) in place
  (`eris-answer/patch.ts`). Parts are numbered from 0 as shown. What the person did moves with a
  part that stays and goes with one that is set or taken out; the answer's names must still hold
  together. An answer laid out from her words becomes composed parts once changed, and her later
  words in that turn leave it. It falls under `desk.eris.*` (ADR 0296) and only changes her answer.
* **Only the parts that differ are drawn** (`eris-answer/views.ts`). An answer's element keeps what
  each part was drawn from; a part that reads the same keeps its element, one that differs is
  drawn in its place, and a part past the ones that were there settles in (reduced motion keeps it
  still). The names of its sliders and steppers live as long as the element; a control that stands
  as it stood keeps where the person has it. A card in place of her words, or another language,
  draws every part anew.

### Consequences

* Good, because a wrong part no longer costs a turn, and the brain can put it right by its place.
* Good, because a ticked box, a moved slider and a picked chart position survive a change.
* Good, because her words lay out with no flicker: a part appears once and then only grows.
* Bad, because a card can now show less than was asked, and only the brain is told; the person
  sees an answer with a part missing until it is put right.
* Bad, because places shift when a part is taken out, so a second change must read the parts list
  the first one answered with.

### Confirmation

`packages/runtime/src/eris-answer/patch.test.ts` holds the parts left out, the change by place,
what the person did moving with its part, the refusals, the elements that stay and the parts that
settle in; `packages/runtime/e2e/eris-card.spec.ts` "a card leaves out the part that does not
read" the same in the desk.

## Pros and Cons of the Options

### Keep refusing the whole card, and write better refusals

* Good, because a card is always what was asked.
* Bad, because the turn is spent whatever the refusal says.

### A patch language over the whole card

* Good, because it reaches inside a part (one row of a table).
* Bad, because it is a second thing to teach every brain; a part is small enough to send whole.

## More Information

Amends ADR 0875 (one command more; a card answers with its parts). After ADR 0889.
