---
status: accepted
date: 2026-12-16
decision-makers: Team endue
---

# Her work runs in lines, and a line that follows waits in its session

Continues [ADR 0727](0727-a-turn-runs-beside-one-that-holds-the-session.md) (a turn runs beside one
that holds the session) and [ADR 0728](0728-her-requests-are-tasks-she-keeps-hearing-while-they-run.md)
(her requests are tasks), and the calls of one answer that run together
([ADR 0776](0776-her-calls-of-one-answer-run-together-ten-at-a-time.md)). Adds `after` to `brain.say`
(`specs/bridge/v0/brain.schema.json`).

## Context and Problem Statement

Every line the person says while Eris works runs at once, beside the others. "When task 1 is done,
summarise it and send it to me" therefore ran before task 1 ended, on a session of its own that heard
task 1's line but none of what it found. The person wants her work organised as lines: work that has
to wait for other work goes into that work's line and runs after it, knowing what it did; work that
can run beside it opens a new line. Each line is one task in her task panel. How do lines of work
run, and who puts a line into one?

## Decision Drivers

* A line that depends on a running request starts only once that request ended, and hears all it did
* Independent lines keep running side by side, as now
* The person's own words decide at once, with no model and no cost: "1번 끝나면 …", "그거 하고 …"
* Eris can follow a request herself when the line needs it and the person said nothing of it
* The panel, a stop by number ("1번 멈춰") and the light threads keep naming one task per line

## Considered Options

* A line said `after` a turn waits for it in the core and runs in that turn's session
* The runtime holds a dependent line back and says it once the earlier task ended
* Every line goes to the brain first, which decides where it goes

## Decision Outcome

Chosen option: "a line said after a turn waits for it in the core", because only the core knows the
session a turn ran in, so only it can run the next line where the brain heard everything, tool results
among them; the runtime holding a line back would start it on a fresh lane that knows only the earlier
line's words. Asking the brain first would cost a turn before every line.

* `brain.say` takes `after`, a turn of the same caller still going. `conversation/follow.rs`: each
  going turn has a place; a line that follows waits for that place to end, then runs on the lane the
  turn ran on (the lane is handed to it instead of let go) or on the conversation's own session. A line
  stopped while it waits still waits its turn and hands on what it got, so the lines after it keep their
  order. A turn that ended already leaves the line to run as any other.
* Lines run side by side: at most five lanes beside the conversation's session (was three), six lines.
* The runtime reads the person's words (`eris/task-follow.ts`, Korean and English): a line that starts
  with "N번 끝나면", "두 번째 거 끝나고", "그거 하고 나서", "끝나면", "이어서", "when task 2 is done",
  "then" joins that task's line (`eris/task-lines.ts`) and is said after its last open turn.
* Otherwise the core tells a line of the person's other requests still running, by turn, and pins
  `desk.eris.after` while there are any: Eris calls it when the line uses what one of them finds or
  works on the same windows or files. It waits until that request's task ends (at most 240 s a call)
  and answers how it ended with its answer; her task joins that request's line.
* A task that follows keeps the line's first task in `follows` and takes the line's number. The panel
  lists a line as one entry where its most pressing task would be, the tasks that follow under its
  first, marked "next", one waiting its turn as an empty ring with "queued". "1번" names the line; its
  stop stops every task in it from the one that runs, those still waiting their turn among them.

### Consequences

* Good, because "summarise it when it is done" runs after the work and knows what the work found.
* Good, because the person's words decide where a line goes at once and for free.
* Bad, because a line Eris follows herself waits on its own lane, not in the request's session: it gets
  the request's answer, not its tool results.
* Bad, because six lines may run at once, each with a brain session of its own.
* Neutral: splitting one large request into lines that run side by side and are summed up in the first
  is the next step, and keeps these lines.

### Confirmation

`crates/desk-core/tests/eris_follow.rs`: a line after a turn on a lane waits and runs in that lane's
session; after a turn on the conversation's session it takes that session; stopped while it waits it
never runs; a line hears the requests still going; one after a turn that ended runs at once. Runtime:
`eris/task-follow.test.ts`, `task-lines.test.ts`, `task-after.test.ts`, `task-control.test.ts`,
`tasks.test.ts`, `turn.test.ts`, `shell/task-panel-lines.test.ts`, and `desktop/desk`
`shell-bridge.test.ts`.
