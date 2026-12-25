---
status: accepted
date: 2026-12-16
decision-makers: Team endue
---

# Her tasks read as a time line, and what needs the person comes first

Continues [ADR 0758](0758-each-task-of-hers-unfolds-to-how-it-goes.md) (each task unfolds to how it
goes) and [ADR 0729](0729-her-tasks-slide-in-at-the-right-and-the-rail-moves-over.md) (her tasks slide
in at the right). Uses the icon set of [ADR 0756](0756-one-icon-set-and-an-app-names-its-icon.md)
and the handed work's waits of JN-04 (`Helper.waiting`).

## Context and Problem Statement

The task panel showed every open task unfolded, each head a number, a request, one line and a timer.
With a few tasks at once it was a wall of rows: the person could not see at a glance which tasks
waited for their judgment, where each one went, when it started or how long it had taken. A task
whose handed work waited for the person's yes (a baton to pass, files to change) stayed under "at
work" with a blue mark, as if nothing were asked of them. How does the panel read at a glance, and
which tasks does it put first?

## Decision Drivers

* What waits for the person's judgment is first, counted on the dock button and in the header
* A head says when it started, its state, the request, where it went and how long, in two lines
* The same marks as the rest of the desk: the star only where an agent is at work, the warning tone
  for what needs the person, the danger tone for a failure, the info tone for handed work
* The task number stays, so "2번 멈춰" still names it
* Tokens and icons of the design system only; no new motion

## Considered Options

* A time line: a column with the clock each task started at, a line down a group through each
  task's state mark, the request with the icons of where it went, the elapsed time with a word
* A plain list like a mail client's, one row a task with an app icon and a status chip
* Cards for what needs the person above a list of the rest
* Tabs, one a group

## Decision Outcome

Chosen option: "a time line", which the person picked from five mockups. It keeps the time they asked
for (a start clock and the elapsed time) and splits the list into groups without adding a control;
cards and tabs hide part of the list, and a plain list loses when each task started.

* `shell/task-detail.ts`: `asksPerson(helper)` is a handed run that waits for the person's yes
  (baton or approval) or for input. `groupOf` lists such a task under waiting, with the task's own
  waits; a run waiting for its turn stays at work. `timeOf` gives the elapsed time and its word per
  group (waiting, working, since handed, took); `clockOf` the start clock in 24-hour time.
* `shell/task-marks.ts`: the state mark (a half-filled warning ring while it waits, the star while she
  works, a dotted info ring while other agents carry it, a check, a cross or a dash once it ended),
  and up to four icons of where it went: an app's own icon, the wrench for the desk's own tools, a
  panel for a window, the program's mark of a local agent, a person for an endue agent. A place that
  waits or failed carries the dot of its tone.
* `shell/task-row.ts`: the head is the start clock, the state mark, the request with its icons, a line
  with the number ("2번 · …") and what it does or waits for, and the elapsed time with its word. Answer
  and Stop show once a task is unfolded.
* `shell/task-panel.ts`: every task starts folded. The header says how many wait for the person
  ("판단 2") before the count; the dock button counts what waits, in the warning tone, else what is at
  work. The waiting group is titled "내 판단 필요" in Korean.

### Consequences

* Good, because what needs the person is one glance: first group, warning marks, count on the dock.
* Good, because each head reads in two lines and the list stays short with every task folded.
* Bad, because an open task's steps need a press now, where they were shown before.
* Bad, because the head says what a handed run waits for in the words of its state, not the
  question itself: the run keeps no question text.

### Confirmation

`packages/runtime/src/shell/task-detail.test.ts` (groups, time words, clock), `task-marks.test.ts`,
`task-panel.test.ts` (dock count and tone, header, head parts, a handed approval listed as waiting)
and `task-panel-handed.test.ts`. By hand on the Mac: ask Eris two things, one that hands work to a
local agent that asks to change files, and open the panel.
