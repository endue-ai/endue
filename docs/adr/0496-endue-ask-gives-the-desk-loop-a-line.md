---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# `endue ask` gives the running desk's agent loop a line, as an agent of its own

## Context and Problem Statement

From a terminal, a script or another agent, there was no way to have the desk work on a line with
its own loop: `endue run` is one text turn against a brain's address with no tools, and `endue mcp`
(ADR 0086) lends an outside agent the desk's commands, not the desk's loop. No socket connection
may call as `agent:eris` (ADR 0434), so a line from the socket must never borrow what the person
granted Eris (#1116, ED-16 of #1094). How does one command give the running desk a line, show the
steps and answer with the result, without the line acting as the person?

## Decision Drivers

* The same loop, brain and tools as Eris, and none of her grants, memory or session
* A line from the socket is not the person's own act: it grants and approves nothing by itself
* A script can tell done, failed, bad input and "waiting for the person" apart by the exit code
* Ctrl-C stops the turn, as Stop does

## Considered Options

* Extend `endue run` to reach the desk when one runs
* Have `endue ask` drive `brain.say` as the agent, as the talk line does
* A new bridge method `brain.run`: an agent's own turn in a conversation of its own

## Decision Outcome

Chosen option: "`brain.run`", because `brain.say` is the talk line's conversation: its session,
Eris's memory and episodes, the desk's context. A turn of its own keeps all of that apart, and a
new method keeps `endue run`'s behaviour on a server unchanged.

* `specs/bridge/v0/brain.schema.json` (spec change, additive): `brain.run { text, attachments?,
  scope: brain:converse } -> { turnId }`, the turn's events as `brain.turn`, and the turn event
  kind `waiting`: an act of this turn waits for the person's approval.
* `crates/desk-core/src/socket_run.rs`: only an `agent:<id>` caller other than Eris may call it.
  The turn runs in a conversation of its own (no state file, no desk context, no `desk-remember`),
  with the same brain, tool routing and approvals; every tool call runs as the calling agent, also
  when the brain's call says otherwise. Scopes are asked for on the desk at their first use and
  `agents.<id>.allow` caps them. The prompter (the desk's own yes) never decides one of these
  turns' approvals: with nobody to answer, the act is held. Nor does an always grant or a level:
  an act that cannot be taken back always waits for the person's answer (ADR 0664). When the caller's connection ends, the
  turn stops as `brain.stop` stops it, unless an act waits: that stays held for the person.
* `crates/desk-cli/src/ask.rs`: `endue ask [--agent <id>] [--file <path>]... [--wait <seconds>]
  [--start] [--] <line>`. It becomes `agent:<id>` (default `cli`, `eris` refused) on the socket,
  sends the line with piped standard input after it and each file as bytes (ED-12), and follows the
  turn: the answer to stdout and steps to stderr, or with `--json` one line per step (`tool`,
  `tool-result` with `ok`, `waiting`) and a last line with `done`. Exit codes: 0 done, 1 failed, 2
  bad input, 3 still waiting for the person after `--wait` (60 s). With no desk it says so and
  starts none; `--start` starts the installed desk with `--background` and waits up to 30 s.
* `crates/desk-ipc`: `brain.run`'s answer claims its turn's events for the connection, as
  `brain.say`'s does; `Client::set_read_timeout` bounds the wait.

### Consequences

* Good, because a script or another agent gets the desk's loop and tools with exit codes, and every
  act it takes is the agent's, logged and capped as the agent's
* Good, because nothing reaches Eris's memory or the talk line's session
* Bad, because a scope prompt in the middle of a turn has no `waiting` event: the command waits
  until the person answers it on the desk or Ctrl-C ends it. Only the first `brain:converse`
  prompt, before the turn starts, is bounded by `--wait`
* Bad, because standard input that is neither a terminal nor closed (a parent that keeps the pipe
  open) blocks the command; run it with `< /dev/null` there

## More Information

Issue #1116 (ED-16), epic #1094. Builds on ADR 0086 (agent connections), ADR 0078 (approvals),
ADR 0434 (no socket caller is Eris) and ADR 0485 (attachments). `endue run` stays as it is.
Amended by ADR 0664 (#1327, ED-33): no always grant lets a turn's irreversible act through.
