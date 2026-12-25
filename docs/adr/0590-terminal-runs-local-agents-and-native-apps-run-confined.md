---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Terminal runs, local agents' work runs and native apps run confined, the local agents' by choice

## Context and Problem Statement

ADR 0505 confined MCP stdio servers with the macOS sandbox and left three kinds of program for
#1148: a program an agent asks the Terminal to `run`, the work runs of the agent programs on this
computer (Claude Code and Codex, ADR 0110, which outlive the desk, ADR 0580), and native apps
(ADR 0154). Each still ran with the person's full rights. Who is each confined for, what does it
get, and what if it cannot work confined?

## Decision Drivers

* An agent's reach through a program is its grants, as it is through the bridge
* What the person runs themselves stays theirs: a terminal they type in is never confined
* An agent program keeps working: its sign-in, settings, sessions and hosts stay reachable
* A refusal is heard and can be allowed; a program that cannot work confined can still run
* Linux and Windows build and behave as before

## Considered Options

For the local agents' runs:

* Confined by default, like the rest
* Confined when the person turns it on (`endue.local-agents.confined`), off by default
* Not confined; only Terminal runs and native apps

For Codex's own sandbox inside the desk's: keep it, or turn it off when the desk confines.

## Decision Outcome

Chosen: every program below runs confined where the system confines (macOS), through
`desk_confine::Confine` and `desk_sys::proc::SpawnOptions::confine`; the local agents' runs only
when the person turns it on, because their needs are taken from documentation and code paths that
change with each release, and a run that breaks silently for every person who has Claude Code or
Codex is worse than one more setting. Codex's own sandbox is off in a confined run: macOS does not
nest one sandbox in another (`sandbox_apply` fails), so every command Codex ran would fail, and the
desk's sandbox keeps a read-only run read-only instead.

* **Holder.** Each confined program runs for a holder: its refusals go to the `perm` log under it
  (`confined: true`), it reaches the holder's `fs:read`, `fs:write`, `net:fetch` and `net:connect`
  grants (hosts asked at each connection), and the grants window offers to allow what it was
  refused. The desk's data folder, the local agents' copies and the desk's socket are denied after
  every allow (`Core::confine_as`).
* **Terminal runs.** A `proc.spawn` with the invocation id of a command an agent invoked runs for
  that agent (`Core::spawn_confined`): the Terminal's `run` an agent asked for is confined to the
  agent's grants, the folder it runs in included only when granted. A spawn an `agent:`, `mcp:` or
  `routine:` caller makes itself is confined to its own. What the person runs in a terminal, and
  what an app runs for itself, is not. The profile lets a program set its terminal's modes
  (`file-ioctl` on `/dev/ttys*`) and open one of its own (`/dev/ptmx`).
* **Local agents' runs.** Holder `desk.agents.claude` or `desk.agents.codex`. A run reads its work
  folder, and writes it only with access `agent`; reads the images it was given; and gets what its
  program needs (`local_agents/needs.rs`, the table below). Its program's own hosts pass on 443; any
  other passes when its holder was granted it, so a custom API host is one Allow away. The run keeps
  its confinement until it ends; a desk that ends leaves its temporary folder, the run's record names
  it and the proxy's port, and the desk that joins the run again starts a proxy on that port for the
  program's own hosts (its refusals then go unheard until the run ends).
* **Native apps.** Holder: the app. Confined to what its manifest declared and it was granted, its
  own folder readable past the denials, the GPU and IOSurface (`Policy::graphics`) and the shell's
  Mach service its frames go to.
* **Unconfined.** `proc:spawn` with `unconfined` (ADR 0505) lets a holder run a program unconfined:
  the Terminal's program by its command, a local agent's by `claude` or `codex`, a native app's by
  the program its manifest names for this platform, and an app only when its manifest declares it.
  A confined program that ended in failure after the sandbox refused it something no grant allows
  (`Refusal::Other`) asks, on the card an MCP server gets, whether it may run unconfined.
* **Elsewhere.** Where nothing confines (Linux, Windows) a spawn given a confinement is
  `unsupported`, never started unconfined instead. Amended by ADR 0691: a program that would run
  confined for an agent, an MCP server or a routine (its own spawn, a Terminal run it asked for, its
  local agent run) no longer starts as before there; it starts only once the person let its holder
  run it unconfined, on the card above, and is refused, the card named, until then. The person's own
  runs, an app's own programs and native apps start as before.

### What each program gets

Paths are written from the home folder; `$CLAUDE_CONFIG_DIR` and `$CODEX_HOME` count when set. Every
run also reads the folders on its PATH (outside the home folder the one above a `bin` folder, but
never a whole disk or a folder the home folder is in: `/bin` opens itself alone), the install
folder of the interpreter a script program names (`#!/usr/bin/env node`), its own install folder
and the `.app` it is inside of (the Codex inside OpenAI's app), `~/.gitconfig` and `~/.config/git`,
and gets a temporary folder of its own (`TMPDIR`, npm and XDG caches).

| Program | Reads and writes | Reads | Keychain | Hosts (443) | Variables |
| --- | --- | --- | --- | --- | --- |
| Claude Code | `~/.claude`, `~/Library/Caches/claude-cli-nodejs`, `~/.local/state/claude`, `/tmp/claude*` | `~/.claude.json`, `~/.local/share/claude` | yes: its sign-in is there | `api.anthropic.com`, `claude.ai`, `console.anthropic.com`, `platform.claude.com` | `DISABLE_AUTOUPDATER=1`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` |
| Codex | `~/.codex` | | no | `api.openai.com`, `chatgpt.com`, `auth.openai.com` | `--sandbox danger-full-access` in place of its own |

No telemetry host is listed: Claude Code's telemetry, error reports and update checks are off in a
confined run, and Codex sends none by default. Shell start files (`~/.zshrc` and the like) are not
read: they often hold secrets; a refusal shows in the grants window. To add a need, add it to
`local_agents/needs.rs` and this table. What a program's next run acts on it reads and never changes, though
the folder around it is written ([ADR 0926](0926-a-confined-program-changes-nothing-another-program-runs-later.md),
[ADR 1004](1004-what-runs-later-stays-as-it-is-wherever-it-is.md)).

### Consequences

* Good, because an agent reaches through a program only what it reaches through the bridge, and
  sees why when it cannot.
* Good, because the person's own terminal, and the local agents until they choose, work as before.
* Bad, because a local agent's confined run fails where its needs moved; the refusal names what, and
  the card offers to run it unconfined.
* Bad, because a joined run's refusals are not heard, and a proxy whose port was taken leaves it
  without network until it ends.
* Bad, because a native app that writes its own files outside its grants needs a grant or to
  declare `unconfined`.

### Confirmation

`crates/desk-core/tests/confine_runs.rs` checks who each program runs for and what it gets on every
system; `confine_runs_macos.rs` runs a Terminal run, a local agent's run and a native app on macOS,
refused outside their grants and allowed inside; `crates/desk-sys/tests/proc_confined.rs` spawns
confined in pipes and a PTY on macOS and checks `unsupported` elsewhere.

## More Information

Follows [ADR 0505](0505-programs-run-confined-by-the-os-sandbox.md); amends
[ADR 0580](0580-a-local-agents-run-outlives-the-desk-and-is-joined-again.md) and
[ADR 0154](0154-a-native-app-is-a-process-the-desk-starts-with-its-two-connections.md). Issue #1148, epic #1094.
Amended by [ADR 0691](0691-where-nothing-confines-an-agents-program-waits-for-the-person.md) (#1333).
Amended by [ADR 0692](0692-an-apps-program-for-an-agents-command-runs-within-its-grants.md) (#1334):
any app's program started while serving an agent's command runs within that agent's grants.
