---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# Her requests are tasks, and she keeps hearing while they run

Continues [ADR 0727](0727-a-turn-runs-beside-one-that-holds-the-session.md) (a turn runs beside one
that holds the session) and amends [ADR 0409](0409-a-turn-shows-its-components-and-can-be-stopped.md)
(a turn shows its components and can be stopped) and
[ADR 0503](0503-hey-eris-wakes-her-through-an-engine-on-this-computer.md) (Hey Eris).

## Context and Problem Statement

Turns now run side by side, but the desk still showed and stopped one: her card follows the newest
turn, and Stop on it stops that one. A spoken turn closed her ear until its answer was said: her
name did not open it while she thought, and a click dropped the answer it was waiting for. The
person wants her to take a request and stay free for the next, to see every request at work, and
to stop or ask about one by a quick word. How are her running requests named and controlled, and
how does she listen while they run?

## Decision Drivers

* Every request at work can be told apart, stopped and asked about, by a button or by a word
* A word that names a task needs no model: it must be quick and cost nothing
* A line that does not name a task goes to her as before; no request is mistaken for a stop
* A request she was thinking about is not lost when the person speaks again

## Considered Options

* A list of her tasks in the store, numbered, read by the panel and by a parser of short lines
* Her card shows every turn and the person stops them there
* Every line, a task's name included, goes to the brain, which stops tasks with a tool

## Decision Outcome

Chosen option: "a list of her tasks, numbered, and a parser of short lines", because a number is
the quickest thing to say, a list in the store serves the panel, her card and the voice alike, and
a rule read on the device costs nothing. One card for every turn would crowd her; the brain would
cost a turn and seconds for a stop.

* `eris/tasks.ts`: every turn that `mountTurns.begin` opens is a task in `DeskState.erisTasks`: its
  line, typed or heard, running or waiting for an approval, what it works with now and how many
  calls it made, and how it ended. Each open task keeps the smallest number free when it began, so
  "2번" names one task until it ends. The last five ended tasks stay.
* `eris/task-intent.ts` reads a line of at most seven words that stops a task ("2번 멈춰", "두 번째
  거 그만", "메일 거 취소해", "stop task 2") or asks how it stands ("1번 어디까지 했어?"); the task
  is named by its number, by "그거"/"that one" (the newest), or by words of its line. Korean and
  English for now; "stop everything" stays ADR 0620's.
* `eris/task-control.ts`: a line that names exactly one open task stops it (`brain.stop` of its
  turn) or says how it stands; several get a question back with their numbers; none, and the line
  goes on to her. Typed lines are read before "how far along" (`Composer.ts`), spoken ones in
  `spokenAnswer`.
* `eris/talk.ts`: a click while a spoken line she sent thinks lets its turn go on and opens her
  ear; its answer comes through `later` (shown, and said aloud unless her ear is open). Her name
  opens her ear while she thinks too (`hey-mount.ts`). Escape still stops the turn and drops it.

### Consequences

* Good, because a request that waits never keeps her from hearing the next one.
* Good, because a stop by number or name reaches the one task meant, at once and at no cost.
* Bad, because a later answer may come while she speaks another: it is shown, not said, then.
* Neutral: the task panel that shows the list comes with ADR 0729.

### Confirmation

`packages/runtime/src/eris/tasks.test.ts`, `task-intent.test.ts`, `task-control.test.ts` and
`talk.later.test.ts`.
