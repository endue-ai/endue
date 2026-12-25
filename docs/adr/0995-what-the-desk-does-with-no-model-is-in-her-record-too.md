---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# What the desk does with no model is in her record too

Extends ADR 0096 (a turn that ended in words is kept as an episode) to the lines of ADR 0472, ADR 0977
and ADR 0984 to ADR 0992, which no brain hears.

## Context and Problem Statement

A line that plainly asks for a small act, "크롬 열어 줘" or "turn off wifi and bluetooth", is done by the
desk itself. Its turn ends before the place where a turn is kept, so nothing of it is in her record.
More and more of a day goes that way: apps by their names, sites, windows, volume, several in one line.
What the person asks for every day is then the one thing her record does not have. The person does not
see it in Memory, no later line can be offered the command that worked for it, and what is to learn from
the day's record (habits, what worked, what failed) has nothing to learn from. How is it kept, and what
may it not change?

## Decision Drivers

* The record is whole: what was asked, done and said, and whether it worked
* A turn of a brain stays about what was talked of: acts are many, and say little
* The act stays as fast as it is
* No new file format, and nothing kept that was not kept of a brain's turn

## Considered Options

* An episode like any other, by a writer of its own: `desk`
* A log of acts apart from memory
* The activity feed or the conversation's lines as the record

## Decision Outcome

Chosen: an episode by `desk`, because the file, the index, forgetting, sync and the Memory app hold it as
it is, and its writer is enough to tell it apart.

* It is kept when the turn ends in what the desk says of it: done, unsure, short of it, refused or
  failed, each step with whether it worked. A turn the person stopped is not kept, as a brain's is not,
  and one handed to the brain is kept once, by her.
* It is kept after her words are on their way and before the turn says it is over. What looks like a
  secret in the line is masked, as in the conversations (ADR 0506).
* The newest three turns a brain is told of are those a model answered (`Memory::turns`). The meaning of
  an act is not read (ADR 0994), so none is told as an earlier turn, and acts do not count towards the
  model's download.
* A search of words finds acts like turns. So a command that worked for a like line is offered earlier
  (ADR 0495), whoever ran it.
* Memory shows it among the conversations as "바로 처리한 일", and forgets it like the rest.

### Consequences

* Good, because what a person asks for each day is there to be seen, forgotten and learned from.
* Good, because a brain's turn carries no more than before.
* Neutral, because her record grows faster: some 300 bytes an act, so a hundred a day are 11 MB a year.
  A page of the list copies its own entries now, not all there are.
* Bad, because the same act many times fills the list of conversations. Folding them is left until it is
  seen to be in the way.

### Confirmation

`crates/desk-core/tests/quick_kept.rs` (one act, several, a failure, a stop, a brain's line, what a later
turn is told), `crates/desk-memory/tests/acts.rs`, `packages/runtime/src/eris/meaning-model.test.ts` and
`apps/memory/tests/model.test.ts`.
