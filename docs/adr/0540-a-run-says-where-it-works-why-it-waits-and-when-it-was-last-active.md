---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# A run says where it works, why it waits and when it was last active

Builds on ADR 0100 (one registry for agents and their runs), ADR 0110 (the agent programs on this
computer), ADR 0536 (a run's `limit`) and ADR 0471 (a run's keep-awake hold).

## Context and Problem Statement

Fleet (#867) is to order runs by who needs the person and say why. A `run` item says its agent, state,
start, end and result. `waiting` meant an approval or an A2A task asking for input, and the item did
not say which. A local agent asked through `agents.ask` was no run item at all: its `LocalAgentRun`
knew its folder and session, but no view saw it beside the other runs, and `agent.cancel` could not stop
it. What must a run say, who fills it in, and how often is it written?

## Decision Drivers

* Any view (a board, a list, a timeline, Eris) orders runs and says why from the item alone
* Views written before keep drawing runs as before: every new field is optional
* Nothing is guessed: a field is there when the core or the reporter knows it
* A stream of steps must not write the index on every line

## Considered Options

* New optional fields on `run`, filled by the core and by `agent.report`; local runs as items
* A separate `run-status` item kind beside `run`
* Leave local runs to the apps that start them (the local-agents app's `agent.report`)

## Decision Outcome

Chosen option: "new optional fields on `run`". One kind keeps every view's query and drawing as it is,
and only the core sees every local run from start to end.

* **Fields.** `cwd`, `project`, `branch`, `session`, `access` (`read-only`, `agent`), `waitingFor`
  (`approval` with `approval`, the one rule the schema ties; `answer` with `question`, 500 characters;
  `limit` on a `failed` run with `resumesAt`), `activeAt` and `shares`. `agent.report` takes the same
  except `shares`, which only the core computes, and `waitingFor: approval`, which is the core's own
  record. A field past the item spec's length is `invalid_params` and keeps nothing.
* **Local runs.** Each `agents.ask` is a run under `{ connector: "desk.agents.local" }` with its
  `runId`, its program (`claude`, `codex`) as its agent and the prompt's first line as its title; the
  registry lists the program as a `local` agent. The run's watch holds the core weakly, so the core
  keeps local runs once it is shared (`route_tools`, as boot does). `agent.cancel` with that source
  stops the program as `agents.stop` does.
* **Where.** `project` and `branch` are read from files, never from a git program: the nearest folder
  at or above `cwd` with `.git`; a linked work tree is named by its main repository (`commondir`);
  `branch` is what `HEAD` names, absent when detached.
* **Why it waits.** Claude Code's own ask-the-person tool (`AskUserQuestion`) makes the run `waiting`
  with `waitingFor: answer` and the question until its next step. Codex's non-interactive mode has no
  such step. An A2A task asking for input is `answer` with no question. A run that ended on its
  program's limit message is `failed` with `waitingFor: limit` and `resumesAt` when the account's
  window named a reset; otherwise it is `failed` with its text alone.
* **Last step.** `activeAt` moves on every step and change of state. A change of state always writes
  the item; a step that moves `activeAt` alone writes at most once a second per run on the core's
  clock, and the latest value goes out with the next write.
* **Shares.** Whenever a run with `access: agent` starts, ends or is reported again, the core names,
  for each such run still running or waiting, the others in the same canonical folder.

### Consequences

* Good: Fleet and Eris can say "waits for your answer", "stopped by its limit until 18:00" or "two
  agents are writing in api" from the items alone.
* Good: a long run costs at most one index write a second.
* Neutral: an app that reports the runs it starts through `agents.ask` (the local-agents app) is now
  seen twice, under its own source and under `desk.agents.local`; #870 carries the new fields into a
  view's entries and settles which one a board draws.
* Bad: a core that is never shared keeps no local run items; runs an earlier session left `running` in
  the index are not ended here.

## Validation

`cargo test -p desk-bridge --test contract`, `pnpm exec vitest run packages/bridge` (the vectors),
`cargo test -p desk-core --test agent_run_fields --test local_agent_run_items --test agent_runs --test
local_agent_runs` and `pnpm exec vitest run packages/app-sdk apps/fleet` unchanged.
