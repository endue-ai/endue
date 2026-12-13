---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Where nothing confines, an agent's program waits for the person's answer

## Context and Problem Statement

ADR 0505 and ADR 0590 confine the programs the desk starts for an agent, an MCP server or a routine
with the macOS sandbox, and ADR 0665 adds the local agent programs an agent asks for. Where the system
cannot confine a process (Linux and Windows today, or a Mac without `/usr/bin/sandbox-exec`), both
ADRs let such a program start "as before": with the person's full rights. The requirement of epic
#1094 is that no process an agent starts runs with more than its grants. What does the desk do with
such a spawn where it cannot confine it?

## Decision Drivers

* No program an agent, an MCP server or a routine starts runs with more than its grants unless the
  person said so for that program
* One answer for one question: the card and grant macOS already uses for `proc:spawn` with
  `unconfined` (ADR 0505), so nothing new to learn
* What the person runs themselves starts as before
* Linux and Windows keep building and working; their confinement stays with #61

## Considered Options

* Start it as before, with "no isolation" in its log (ADR 0505, ADR 0590)
* Refuse it outright until the system can confine
* Ask the person, on the `unconfined` card, and start it only on their yes

## Decision Outcome

Chosen: ask, because a refusal with no way past it leaves agents and MCP servers unusable on Linux and
Windows, while starting silently gives an agent the person's rights. Where `desk_confine::availability`
answers `None`, a spawn that would run confined runs only for a holder with a lasting `proc:spawn`
grant with `unconfined` that covers its program, the grant a "Run it unconfined?" card gives.

* **`proc.spawn`.** `Core::spawn_confinement` decides first who the spawn is for
  (`Core::spawn_confined`, unchanged). For a holder (an `agent:`, `mcp:` or `routine:` caller, or the
  agent of the invocation an app spawns for, the Local agents app's included) whose program would run
  confined, the core asks the person on that card (`Core::unconfined_here`, duration always) and
  waits; on yes it starts unconfined, otherwise the call is `permission-denied`, its reason naming
  the card and its `permission` the `unconfined` scope. An agent outside its allowlist is not asked.
* **`agents.ask`.** The same in `Core::local_confinement` for an asker's run, for `claude` or
  `codex`. The person's own run, confined by the setting `endue.local-agents.confined`, starts as
  before.
* **MCP stdio servers.** `desk-mcp-client`'s `confined::mode` asks on the server's card ("The MCP
  server … cannot work confined …: this system cannot confine anything yet") and waits; on yes the
  server starts unconfined and its log says so, otherwise it stays off and its log and state say
  why. A held grant starts it at once, as on macOS.
* **Unchanged.** The person's own spawns (a terminal they type in, an app's own program, a native app
  the person opens: its process starts when one of its windows opens and, like an app's own spawn,
  runs for the app, not an agent) and every decision on macOS.
* **Test seam.** `desk_confine::pretend_unavailable` makes a process answer `None` from then on. It
  only takes confinement away, so it cannot widen what a program reaches.
* **`desk-sys`.** `SpawnOptions::confine` given where nothing confines is still `unsupported`; the
  core no longer passes none for a holder's spawn there, so no holder's program starts unconfined
  without the grant.

### Consequences

* Good, because no agent, MCP server or routine gets the person's rights on any system without the
  person's yes for that program.
* Good, because the card and grant are the ones the person already knows from macOS, and a yes lasts.
* Bad, because on Linux and Windows every MCP server and every agent's program asks once before it
  first runs, until #61 confines there.
* Bad, because a routine running unattended waits for, or is refused without, an answer.

### Confirmation

`crates/desk-core/tests/confine_unavailable.rs`, with confinement reported unavailable: an agent's,
an MCP server's and a routine's spawn are refused with the card named; a yes runs it and is kept; the
`unconfined` grant runs it; a Terminal run an agent asked for is refused while the person's own runs;
an agent's `agents.ask` waits for the card while the person's runs.
`crates/desk-mcp-client/tests/unconfined_here.rs`: the fixture server stays off without the card's
yes and starts unconfined with it.

## More Information

Amends [ADR 0505](0505-programs-run-confined-by-the-os-sandbox.md),
[ADR 0590](0590-terminal-runs-local-agents-and-native-apps-run-confined.md) and
[ADR 0665](0665-an-agents-local-agent-run-is-confined-to-its-grants.md). Issue #1333, epic #1094.
