---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Eris's delegated work and cut turns survive a restart, kept by the core

## Context and Problem Statement

ADR 0445 kept the scheduler and its history for the running desk session only. Quitting or a crash
during delegated work lost the list, the replies already given and any sign of what was cut, and a
turn of Eris's own that a quit cut short left no trace (#1094, ED-22). What is kept, by whom, and
what happens to unfinished work at the next start?

## Decision Drivers

* Nothing is lost silently: the person sees what was cut and what had finished
* Nothing starts again by itself, because a worker may change files
* A turn of Eris's own is never run twice
* The record outlives the page and the runtime's memory

## Considered Options

* The core keeps the tasks the runtime's scheduler reports, and ends cut turns in the conversation
  store of ADR 0506
* The runtime keeps its rows in its own key-value store (`store.set`)
* Move the scheduler into the core

## Decision Outcome

Chosen option: "the core keeps what the scheduler reports", because the scheduler already works
and its workers are commands the runtime runs, while one `store.set` value is capped at 64 KiB and
a batch of sixteen replies is larger. Moving the scheduler is a larger change for no gain here.

* **Store.** `brain.delegations.save`, `list` and `clear` under `brain:converse`; one JSON file per
  batch in `delegations/` in the data folder, rewritten as its tasks change. List is newest batch
  first, 40 tasks a page.
* **Restart.** At open, every task that was `queued` or `running` is `interrupted`. The work list
  offers Run again: the same task, the same agent, with the replies its prerequisites already gave.
  Batch numbers continue from the highest kept one.
* **Cut turns.** At open, a current conversation whose last turn has the person's line, and maybe
  steps, but no answer is ended with an error line marked `cut`, naming the steps it had done. It is
  never run again. At the next start Eris says once, in a notification, what it was, what it had
  done and what it had not; the runtime keeps which turn it told.
* **Clear.** Removes every batch none of whose tasks is queued or running.

### Consequences

* Good, because a restart shows the list as it was, with interrupted work marked and its replies.
* Good, because the cut turn is told once and only once, from what was recorded.
* Bad, because a local agent's run that outlived the desk is not joined again yet: its output reaches
  the desk through pipes. That follows in #1176, and ADR 0580 joins it.

### Confirmation

`crates/desk-core/tests/delegations.rs`, `crates/desk-core/tests/conversations.rs`
(`a_cut_turn_is_told_once_and_never_run_again`), `packages/runtime/src/eris/delegation-store.test.ts`
and `packages/runtime/src/eris/cut-turn.test.ts`.

## More Information

Amends ADR 0445. Builds on ADR 0506 (conversations with Eris). Amended by ADR 0580: a task whose
run outlived the desk is joined, not interrupted.
