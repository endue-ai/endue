---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# A local agent's run outlives the desk and is joined again at its next start

## Context and Problem Statement

A run of `agents.ask` (ADR 0110) was the desk's child: its output reached the core through pipes,
the run list lived in memory, and dropping the run killed its program. A quit, a crash or an update
during Eris's delegated work ended the program or left it writing into a broken pipe, and ADR 0507
could only mark the task `interrupted` with Run again, starting the same work a second time
(#1176). Eris's delegated local tasks did not even run there: they went through the Local agents
app's own spawn (`proc.spawn`). How does a run outlive the desk, how does the next start know it is
the same program, and how does its task find it again?

## Decision Drivers

* A run that is still going is never started twice
* A process id the OS gave away again is never taken for the run's program, nor signalled
* Nothing new in `specs/`: the run, the task and their events keep their shapes
* A quit is not a stop: only `agents.stop` (and Stop task) ends a program

## Considered Options

* Files of the run's own, a process group of its own, and the program named by pid and start time
* Keep pipes, end every program when the desk ends, and leave the task `interrupted` (ADR 0507)
* Start each program under a small supervisor of the desk's that writes its exit code

## Decision Outcome

Chosen option: "files, a group of its own, pid and start time", because it needs no helper
program and nothing on the wire, and the OS already says when a process started.

* **Files.** While a run goes on, `<data>/agents/runs/` holds its record (`<id>.json`: the run as it
  started, its program's pid and start time), what the program writes (`<id>.out`) and its errors
  (`<id>.err`). A thread per run reads them every 50 ms into the same `agents.run` steps as before,
  and removes them once the run ended. A desk without a data folder uses a temporary folder, and its
  runs end with it, as before.
* **Outliving.** The program starts in a process group of its own (a new process group on Windows),
  its input closed, its output in those files, so the desk ending neither signals it nor breaks a
  pipe. Dropping the runs no longer kills it.
* **Identity.** A program is its pid and its start time: Linux `/proc/<pid>/stat`, macOS
  `proc_pidinfo`, Windows `GetProcessTimes`. A zombie or an exited process has ended. A stop
  signals only while both still match; elsewhere no start time is known and no run is joined.
* **Joining.** At a start the core reads every record: a running one whose program is still the
  same is `running` again under its id, its files read from their start (text, tools, session)
  before it is listed, and it ends as any run, done with its answer when the program gave one; the
  exit code of a program the desk did not start is unknown. A record whose program is gone is
  removed, and one a stop had not yet ended is ended. Run ids continue after the highest kept one.
* **Tasks.** A delegated read-only task for Claude Code or Codex, on a desk whose core found that
  program, is now a run of `agents.ask` in the Local agents app's work folder (`folder` inside it),
  not the app's spawn; the app's timeout and PATH settings do not apply to it. It is handed over
  with `desk.agents.ask`, Eris's own tool for read-only work, invoked as Eris as every worker is, so
  her allowlist and the `perm` log (ADR 0072) still stand between her and the program. The run's
  `started` step tells its id, which the runtime keeps beside the task (`store.set`,
  `desk.eris.delegation-runs`). At a start, before anything may
  run again, an `interrupted` task whose run is still listed shows `running`, Run again leaves it
  alone, and its answer and notice come as usual; one whose run is gone stays `interrupted`.
  Tasks that may change files, other programs and hosts without the core keep the app's spawn.
* **No announcement.** The core hands its local agents no event bus at start, so a joined run says
  nothing on `agents.run` and has no watch: the runtime reads it from `agents.runs` every two
  seconds until it ends.

### Consequences

* Good, because a restart during delegated work loses nothing and runs nothing twice.
* Good, because a pid the OS reused is neither joined nor signalled.
* Neutral, because a quit leaves agent programs working until they finish or are stopped.
* Neutral, because Eris's allowlist, where the person keeps one, must cover `desk.agents.ask` for
  her delegated read-only Claude Code and Codex tasks, where it covered `endue.local-agents.ask`.
* Bad, because a joined run's run item (ADR 0540) is not ended and other holders of
  `agents:manage` do not hear its end, until the core hands its runs the bus at start; with no
  watch, nothing claims its session either, so the watch of sessions people start (ADR 0541) may
  show it as theirs until it ends.
* Bad, because a run whose program ended while the desk was closed is not read again: its answer
  is lost and its task waits for Run again.
* Bad, because between the core starting a run and the runtime keeping its id a crash leaves the
  task without its run: Run again could start it a second time.

### Confirmation

`crates/desk-core/tests/local_agent_rejoin.rs`, the `program` unit test in
`crates/desk-core/src/local_agents/program.rs`, `packages/runtime/src/eris/delegation-local.test.ts`
and the app e2e `e2e/specs/eris-delegation-restart.spec.ts`. By hand on a Mac: delegate to a real
Claude Code, quit the desk while it works, start it again.

## More Information

Amends ADR 0507 (a task's run that outlived the desk) and ADR 0110 (runs of `agents.ask`).
