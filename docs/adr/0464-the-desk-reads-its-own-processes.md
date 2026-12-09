---
status: accepted
date: 2026-12-10
decision-makers: Team endue
---

# The desk reads its own processes, and Eris asks it instead of the Terminal

## Context and Problem Statement

Asked how much memory and CPU the desk uses, Eris had no tool that knew (#1115). She ran programs in
the Terminal, each one approved by the person, and her total left out the voice helper, the desk's
largest process, so her answer named the wrong cause. Asked whether memory was leaking, she read a
program's output again and again for two minutes. Which processes are the desk's, what is each, and
how does Eris read them without the Terminal?

## Decision Drivers

* One read-only call answers "how much does the desk use?", and one more "is it growing?"
* The same processes every time: the desk's own process tree, not a name match
* Nothing private leaves: command lines can hold paths and tokens
* No approval for reading the desk's own processes, and nothing for other programs on the computer

## Considered Options

* Leave it to the Terminal
* A System Map command over `proc.spawn` of `ps`
* A core method, `app.processes`, and a runtime command, `desk.processes`

## Decision Outcome

Chosen option: "a core method and a runtime command", because only the core knows the desk's own
process id and which programs apps started.

* **What is listed.** The desk's process and every process under it in the system's process list,
  breadth first, each once. The browser engine's processes are told apart by their `--type`: `gpu`,
  `page` (renderers), `utility` (named by its service). A program an app started with proc.spawn,
  and its children, is `program` with `startedBy`; any other process the desk started, such as the
  voice helper, is `helper`.
* **What each carries.** pid, parent, kind, the program's file name, resident memory with shared
  pages included, and CPU as `ps` reports it. Command lines are read to tell the kinds apart and
  never returned.
* **Who may read it.** `app.processes` needs `perm:manage`, as `app.stats` does. `desk.processes` is a
  read-only desk command, so Eris runs it without asking (ADR 0369).
* **Two samples.** `desk.processes` with `sampleSeconds` (at most 60) reads twice that far apart on
  the runtime's clock and gives each process's change in memory and the total's.
* **How it is read.** `ps` twice, once with the program's path last and once with the command line
  last, since a path may hold spaces; `LC_ALL=C` keeps the numbers' decimal point.

### Consequences

* Good, because the answer covers every process of the desk, the voice helper included, in one call
  and with no approval.
* Good, because a program the person runs in the Terminal is named as the Terminal's, not the desk's.
* Bad, because a page process is not yet tied to the app and window it draws: the engine gives the
  core no renderer id.
* Bad, because a sum of resident memory counts shared pages once for each process, and `ps`'s CPU
  means a recent share on macOS and a lifetime average on Linux. The command says the first; the
  contract says both.
* Bad, because Windows has no process list the core reads yet: the call answers `unsupported` there.

## More Information

* `specs/bridge/v0/apps.schema.json` (`AppProcessesRequest`, `DeskProcess`), `crates/desk-core/src/core_processes.rs`,
  `packages/runtime/src/policies/process-tools.ts`.
* ADR 0369 (Eris runs safe desk commands without a scope prompt), ADR 0457 (her voice).
* Issue #1115.
