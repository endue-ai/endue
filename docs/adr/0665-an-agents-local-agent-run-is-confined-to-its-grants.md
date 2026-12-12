---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# A local agent program an agent asks runs confined to that agent's grants

## Context and Problem Statement

ADR 0590 confined a local agent program's work run (Claude Code, Codex) only when the person turns
on `endue.local-agents.confined`, for the holder `desk.agents.<id>`. The requirement of epic #1094
is that no process an agent starts runs with more than its grants. An agent reaches the programs two
ways: `agents.ask` in the core, and the Local agents app's `ask` and `work` commands, which the app
runs through `proc.spawn` on its own grant. Neither confined to the asking agent. How is an agent's
run confined, and what does it get?

## Decision Drivers

* An agent's reach through a program is its grants, as it is through the bridge and the Terminal
* The program still works: its sign-in, settings, sessions and hosts stay reachable
* The person's own runs keep their meaning: the setting still decides them
* No spec change: the core already reads a command invocation from `proc.spawn`

## Considered Options

* Confine an agent's run to `desk.agents.<id>`, as the person's confined run is
* Confine it to the asking agent alone
* Confine it to what both the asking agent and `desk.agents.<id>` were granted

## Decision Outcome

Chosen: both. An `agent:`, `mcp:` or `routine:` caller's run (the callers ADR 0590 already confines
when they spawn) is confined whatever the setting says, to the folders and hosts the asker and
`desk.agents.<id>` were both granted, plus what the program needs (`local_agents/needs.rs`, the
table of ADR 0590, listed once per program). The asker alone would let an agent read, through Claude
Code, what the person never let Claude Code read; the program's holder alone would let any agent
reach what Claude Code was allowed for the person.

* **Who.** `Core::local_ask_confined`: an asker's run is confined for the asker; the person's and
  an app's own follow the setting (`Core::local_run_confined`, unchanged). A lasting `proc:spawn`
  grant with `unconfined` for `claude` or `codex` lets that one asker run it unconfined, as for any
  program it spawns (ADR 0505); the holder's does not count for an asker.
* **What.** `Core::local_ask_policy`: each `fs:read` and `fs:write` pattern of one that a pattern of
  the other covers (`paths::pattern_covers`, conservative), the written ones readable too; writes
  only for `work` (access `agent`), a read-only ask writes only the program's own folders; a host
  when both hold it, asked at each connection, and the program's own hosts on 443. The folder the run
  works in counts only as far as both were granted it. The program's variables are set and Codex's
  own sandbox is off, as in ADR 0590. Refusals go to the `perm` log under the asker.
* **`agents.ask`.** The core confines it from the caller (`Core::local_confinement`).
* **The Local agents app.** For a call from or for an agent, its `ask` and `work` name the command
  invocation in the program's `proc.spawn` (`invocationId`). From the built-in app, an invocation
  still pending for it means: spawn on the app's own grant, as without one, and confine the program
  for the invocation's agent (`Core::local_app_spawn`); `work` gives access `agent`. Naming an
  invocation only ever narrows what runs; one not pending is refused. Other programs the app runs
  (Gemini CLI and the rest) are confined to the agent's grants as any spawn for an invocation is,
  with no needs listed.
* **No confinement on this system.** Left as ADR 0590 has it; #1333 (ED-39) decides it.

### Consequences

* Good, because an agent reaches through Claude Code or Codex only what it and the program were
  both allowed, whichever way it asked, and the person's runs are unchanged.
* Bad, because an agent's run fails until the program's holder was granted the folder too; the
  refusal is on the `perm` log under the agent, and the person's own confined runs show what the
  holder lacks.
* Bad, because an agent's run of a program with no listed needs fails where it needs its own files.

### Confirmation

`crates/desk-core/tests/local_agents_confined.rs` checks who an ask is confined for with the setting
off and on, what the policy holds, and that the app's `ask` and `work` for an agent are confined for
it; on macOS it runs `agents.ask` and the app's spawn and is refused a folder outside the grants.
`apps/local-agents/tests/commands.test.ts` checks that the app names an agent's invocation and not
the person's.

## More Information

Amends [ADR 0590](0590-terminal-runs-local-agents-and-native-apps-run-confined.md). Issue #1332,
epic #1094.
