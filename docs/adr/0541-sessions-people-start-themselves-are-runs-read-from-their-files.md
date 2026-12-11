---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Sessions people start themselves are runs read from their files

Builds on ADR 0110 (the agent programs on this computer), ADR 0535 (counting their session files as
they grow), ADR 0536 (a run's limit) and ADR 0540 (what a run says, and `agents.ask` as runs).

## Context and Problem Statement

Fleet (#867) is to show every agent at work on this computer. ADR 0540 put the runs the desk starts
(`agents.ask`) on the board; a Claude Code or Codex session the person starts in a terminal, the desk's
or another, was nowhere on it. The desk does not start those programs and must not touch them. How
does the core learn where such a session stands, how much may that cost, and what may the desk do
with the run?

## Decision Drivers

* Read only: no program is started, signalled or written to; no file of the programs is written
* Lazy: a desk whose person never opens an agent screen watches nothing
* Bounded: no replay of history, bytes read once, a fixed number of sessions, one slow timer
* One run per piece of work, whether the desk or the person started it

## Considered Options

* Watch the programs' session files and keep one run per piece of a session's work
* Poll the OS process table for agent programs
* Ask each program to report (hooks, a status line)

## Decision Outcome

Chosen option: "watch the session files". They are what ADR 0110 and 0535 already read, they say
what the program asked and why it stopped, and they need nothing installed in the program.

* **When.** `desk.agents.watch` (owner `desk`, boolean, on by default) lets the core watch. It starts
  at the first `agents.*` call that succeeds, never at boot, and only once the core is shared
  (`route_tools`). Turning the setting off drops the watches and the timer at once; on again, the
  watch starts again if the desk had asked.
* **What is read.** File events on Claude Code's `projects/` and Codex's `sessions/`. The first look
  at a file reads its last 64 KiB and drops the cut first line; afterwards only bytes past the kept
  offset are read, in 64 KiB chunks, a line still being written waiting in memory. A line that does
  not parse is skipped and counted. Archived, compressed and sub-agent sessions are not followed.
* **States.** Each program's reader names a step: work, a tool still open, its question
  (`AskUserQuestion`, `request_user_input`), its request to go ahead (`ExitPlanMode`, a Codex shell
  call asking `require_escalated`), the turn's end, an error or the limit message. Open question or
  approval is `waiting` with `waitingFor`; a turn's end is `done` once the session has been quiet for
  60 seconds by the core's clock; an error is `failed`, and the limit message with a known reset is
  `failed` with `waitingFor: limit` and `resumesAt`. Codex keeps no record of approvals it asked for
  interactively, so a state the file never records never shows.
* **Runs.** Under `{ connector: "desk.agents.observed" }`, id `<session>.<n>`: work after `done`, or
  after a failure, is the next `n`, read back from the index after a restart, so a restart keeps one
  run per open session under its id. Title, `cwd`, `project`, `branch` (ADR 0540's work-tree rule,
  else the program's own record), `session` and `activeAt` (the newest record's time) as for
  `desk.agents.local`. The item schema lets an observed run wait for approval without an `approval`
  id, since no desk approval exists for it.
* **One run.** A session a run of `agents.ask` names is the desk's: the watch does not follow it while
  that run is open, nor its records up to when the run ended; an observed run it had opened is
  removed.
* **Bounds.** At most 64 sessions are followed, the most recently active; a 65th makes room by
  dropping a quiet one, else the least recently active one, and the log names what it left out. One
  60-second check runs while a followed run is open, none otherwise; with no file event nothing else
  runs.
* **Open.** When exactly one process in the OS process table runs the session's program in its
  folder (`desk_sys::proc::table`, /proc on Linux, libproc on macOS, none elsewhere) and an ancestor of
  it is a PTY process the core spawned, the run's new `RunOpen { plugin, process }` names that caller
  and process id; `endue.terminal.focus { process }` shows that tab. The OS process id is never in the
  item. Computed when the run is first written in this core, then kept.
* **Hands off.** `agent.cancel` on an observed run answers `unsupported` with a sentence and sends
  nothing. `agent.list` names the programs as `local` agents.

### Consequences

* Good: the board, Eris and any view see the person's own sessions beside the desk's runs, from items
  alone, without anything installed in the programs.
* Good: the cost is one watch per program folder, bytes read once and a timer a minute while
  something is open.
* Neutral: the `endue.local-agents` app reports the runs it starts without `session`, so those are
  both reported and observed until it sends one; #870 settles which one a board draws.
* Bad: runs left open when the watch stops (setting off, desk quit) stay as they were in the index
  until the watch reads their files again. A program killed inside a tool stays `running`; its
  `activeAt` says how long it has been quiet.
* Bad: `open` is found only on Linux and macOS, and not when two processes of the program share the
  folder.

## Validation

`cargo test -p desk-core --test local_agent_watch --test local_agent_watch_limits --test
local_agent_watch_open`, `cargo test -p desk-sys --features proc --test proc_table`, `cargo test -p
desk-bridge --test contract`, `pnpm exec vitest run packages/bridge apps/terminal`. By hand: real
Claude Code and Codex sessions, in a desk terminal and outside it, on macOS.
