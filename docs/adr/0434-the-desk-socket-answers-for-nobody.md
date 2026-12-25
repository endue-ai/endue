---
status: accepted
date: 2026-11-21
decision-makers: Team endue
---

# The desk socket grants nothing and answers no question for the person

## Context and Problem Statement

Every program the person runs can open the desk socket and call as `cli` (ADR 0030): the `desk` CLI,
and also the programs the desk itself starts under narrower callers (an app's process, an MCP
server, a native app). `cli` held `perm:manage`, so any of them could grant any caller anything,
answer the person's prompts and approve an agent's held action, and the narrower caller the desk had
given that program meant nothing. Which of the socket's powers does the CLI need, and which are the
person's alone?

## Decision Drivers

* The CLI keeps what people use it for: apps, grants listed and taken back, the log, themes,
  updates, file history, commands
* A grant, a prompt's answer and an approval are the person's, given in the desk's own window
* A test harness that starts the desk may still answer for it
* Nothing that speaks another protocol is read as requests

## Considered Options

* Tell the desk's children apart from the person's own programs by their process
* Keep `perm:manage` for the socket and trust its file mode
* Take the person's answers away from the socket, unless whoever starts the desk asks to keep them

## Decision Outcome

Chosen option: "take the person's answers away from the socket, unless whoever starts the desk asks
to keep them", because a process can leave its parent and hide where it came from, while what the
socket may do is the desk's own to decide.

* `perm.grant`, `perm.answer` and `perm.approve` are refused to `cli` unless the desk was started
  with `DESK_SOCKET_ANSWERS=1` (`Core::with_socket_answers`, `desk-boot`). The perf runs that answer
  restored files' prompts set it. `perm.list`, `perm.revoke`, `perm.pending` and the rest stay.
* A line that is not JSON is answered and ends the connection; a line longer than 16 MiB ends it.
* No socket connection calls as `agent:eris`, the desk's own agent.
* `desk import --with-data` carries the apps' grants only, each said; an agent's, an MCP
  server's or the socket's are given again on the new desk.

### Consequences

* Good, because reaching the socket gives a program none of the person's answers
* Good, because a program that speaks HTTP or a shell's text to the socket is cut off at its first line
* Bad, because a script that answered prompts over the socket needs the switch at the desk's start
* Bad, because grants an agent or an MCP server held are asked for again after an import

## More Information

Amends ADR 0030. `crates/desk-core/src/core_prompts.rs` (`may_answer`), `crates/desk-ipc/src/serve.rs`,
`crates/desk-ipc/src/wire.rs`, `crates/desk-cli/src/export.rs`, `e2e/perf/wdio.conf.ts`,
`e2e/perf/support/motion-desk.ts`.
