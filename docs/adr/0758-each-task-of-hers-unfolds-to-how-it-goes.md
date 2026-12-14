---
status: accepted
date: 2026-12-14
decision-makers: Team endue
---

# Each task of hers unfolds to how it goes

Continues [ADR 0729](0729-her-tasks-slide-in-at-the-right-and-the-rail-moves-over.md) (her tasks
slide in at the right) and [ADR 0728](0728-her-requests-are-tasks-she-keeps-hearing-while-they-run.md)
(her requests are tasks). Uses what [ADR 0409](0409-a-turn-shows-its-components-and-can-be-stopped.md)
(her card's rows), [ADR 0670](0670-eris-says-how-far-along-she-is-at-milestones.md) (how far along) and
[ADR 0671](0671-before-she-says-done-eris-checks-each-part.md) (her check)
already show for one turn.

## Context and Problem Statement

The task panel listed each task with its request, one line ("Starting", or the app of its latest
call), a timer and Stop. The person could not follow a task: not what it had done, what it waited
for, how far along it was, what it handed off or what came of it. Her card shows all of that, but
only for the newest turn, and turns now run side by side. The desk hears a built-in she runs with its
arguments (her plan, her check, the batch she handed off) but not which turn ran it, so until now
only the newest turn got them. What does each task keep, how does a run find its task, and how does
the panel show it?

## Decision Drivers

* Every task, not only the newest, says what it did, what it does now and what it waits for
* The same words and marks as her card: the star where an agent is at work, a warning dot for what
  needs the person, danger text for a failure
* No change to the bridge: the core's step names the command, not its arguments
* The panel stays short: what ended folds, groups say how many they hold and fold

## Considered Options

* Each task keeps a turn model of its own, and a run goes to the task with the oldest open call of
  its command
* The core adds the turn id to every run it asks the desk for (a bridge change)
* The panel shows only the newest turn in detail, as her card does

## Decision Outcome

Chosen option: "each task keeps a turn model of its own, matched by its open calls", because a turn's
calls run one after another and the core tells a call's step before it runs it, so the oldest open
call of a command is the run's own; it needs no change to the contract. A turn id on every run would
be exact but changes `specs/bridge`; the newest turn alone is what the panel was asked to go beyond.

* `eris/tasks.ts`: a task keeps a `TurnModel` (`turn-model.ts`) and writes its rows to the store as
  `steps`, with `plan` (`desk.eris.progress`), `checked` (`desk.eris.check`), `batches`
  (`desk.eris.delegate`), conversation `urls`, `answering` and its `reply` (600 characters). It
  waits while any approval of its calls waits. Her plan and check are not rows.
* `eris/task-runs.ts`: `RunMatcher` gives a run to the task with the oldest open call of its command;
  a run heard before its step waits for it; an app's call is let go when its result comes.
  `eris/turn.ts` feeds it and gives each run's arguments and answer to that task; her card goes on
  following the newest turn as before. A press on a row is shared with her card (`row-press.ts`).
* `shell/task-detail.ts` words a task: under its request, her plan's count, percentage and step,
  else the place she is at, the handed work's count, "Writing the answer", "Thinking"; what a waiting
  task waits for; why a failed one failed. `shell/task-row.ts` draws it: a head that unfolds the task
  and, along a thread line from its number, the bar, a row per place it went (a press brings it
  forward, one that waits has "Review"), the work it handed off with its state, conversation and
  Stop, what she checked, her answer, and how it was asked with how many calls.
* `shell/task-panel.ts`: groups (waiting, at work, handed, ended) say how many they hold and fold. A
  task whose turn ended while its handed work runs is listed with the handed work. Open tasks start
  unfolded and ended ones folded, until the person turns one. The list keeps its scroll as it is
  drawn each second. The panel is 360px wide.

### Consequences

* Good, because each task shows how it goes, as her card does for one turn, without a bridge change.
* Good, because the tasks hold what the person may ask about by voice later ("1번 어디까지 했어?").
* Bad, because two turns calling the same desk command in the same moment could swap their runs;
  the core would need to name the turn on the run to rule that out.
* Bad, because a task's rows live in the store and are rewritten on each step of every turn.

### Confirmation

`packages/runtime/src/eris/tasks.test.ts`, `task-runs.test.ts`, `turn.test.ts` (two turns side by
side, each with its own plan and handed work), `packages/runtime/src/shell/task-detail.test.ts` and
`task-panel.test.ts`. By hand: ask Eris two things in a row, one that hands work off, open the panel
and unfold each.
