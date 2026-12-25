---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# A confined program gets only what its grants and its own running need

## Context and Problem Statement

ADR 0505 and ADR 0590 confine the programs the desk starts for agents, MCP servers, the Terminal's
`run`, local agents and native apps to their holder's grants. Around the grants the profile let every
program read all of `/Library` and `/dev`, and the proxy let a `net:fetch` grant reach any port of its
host. The epic's second audit (#1094, ED-43, #1337) asks that no process an agent starts run with
more than its grants. How much of the system does a confined program get, and what do the programs the
desk runs for its brain and for Shortcuts fall under?

## Decision Drivers

* A confined program reads its grants and what it needs to start and run, nothing else of the machine
* `net:fetch` means the web; another port of a host is `net:connect`, as the permission's name says
* What runs confined today (`npx` MCP servers, shells and system tools in the Terminal's `run`, node,
  Python, Swift, native apps that draw) keeps running
* The rule says where the desk's own helpers stand, not only the programs agents start

## Considered Options

* Keep the wide system reads and the any-port fetch
* Narrow them to what programs load and use, checked against the programs that run confined today
* Apple's own app sandbox profiles (`system.sb`, `bsd.sb`) imported whole

## Decision Outcome

Chosen option: "narrow them", because each allow then has a reason a program needs it, and the
programs that run confined today were run against the narrowed profile. Apple's profiles are private,
change between releases and allow far more than a command-line program needs.

* **System reads** (`desk-confine` `profile.rs`). Of `/Library` only what programs load from:
  `Apple`, `Frameworks`, `Developer/CommandLineTools`, `Fonts`, `ColorSync`, `Audio`, `GPUBundles`,
  `Java`, `Perl`, `Ruby`, `TeX`, `Managed Preferences`, `Preferences/Logging` and the plists at the top
  of `Preferences` (not its `SystemConfiguration`). `Application Support`, `Logs`, `Receipts`,
  `Caches` and the rest stay shut. `/System`, `/usr`, `/bin`, `/sbin`, `/opt`, `/private/etc`, the
  time zones and the linker's cache stay as they were. The data volume's second path
  (`/System/Volumes/Data/…`) does not reach what the first path is refused; a test holds it.
* **Devices.** Not all of `/dev`: `null`, `zero`, `random`, `urandom`, `tty`, `dtracehelper`,
  `autofs_nowait`, `/dev/fd` (process substitution, `/dev/stdin`) and the terminals `ttys<n>` read,
  `ptmx` read and written as before. The profile is written before its program's terminal exists, so
  "its own terminal" is the terminal class, as it was: a program writes only to the terminal it was
  handed, which was opened before the sandbox.
* **Ports** (`desk-core` `confine.rs`). `net:fetch` of a host reaches ports 80 and 443 through the
  proxy; any other port needs `net:connect` of `host:port`. A refusal on another port is logged as
  `net:connect` of that endpoint, so Allow grants what was asked.
* **System services.** The services a program may look up stay as ADR 0505 lists them: not the
  launch services that start an app nor launchd's job submission. Tests show `open -a` and
  `launchctl submit` are refused from inside, while running a program is not.
* **Revoking a folder grant** does not end a confined process that holds it. The profile is fixed
  when the process starts, so a revoke counts from the next start; host grants are asked at each
  connection and count at once. Ending the processes would need every place that starts one (the MCP
  host, `proc.spawn`, native apps, local agents' runs) to register its process with the grants it
  was started under, which is a change of its own. What already holds: a revoke of the
  `proc:spawn` or MCP server grant ends its process (`core_proc`, the MCP host).
* **The brain's programs** (Claude Code and Codex, `desk-brain-local`) run outside confinement, and
  ADR 0486 records why. **Shortcuts** run outside confinement in the tier the person picks, as ADR
  0640 records.

### Consequences

* Good, because a confined program no longer reads other programs' machine-wide data, install
  history or logs, nor opens devices it has no use for.
* Good, because a `net:fetch` grant can no longer be used for SSH, databases or mail on its host.
* Bad, because a program that loads something from another `/Library` folder is refused it; the
  refusal is heard and the program is offered to run unconfined, as ADR 0505 has it.
* Bad, because a program that fetched from a host's non-web port with only `net:fetch` (a dev server
  on `:3000`) now needs `net:connect` of that port; its refusal names that scope.
* Neutral: a revoked folder stays readable by a running program until it ends.

## More Information

Amends [ADR 0505](0505-programs-run-confined-by-the-os-sandbox.md) (the system folders and the
proxy's rule for `net:fetch`) and [ADR 0590](0590-terminal-runs-local-agents-and-native-apps-run-confined.md).
Issue #1337. Tests: `crates/desk-confine/tests/macos.rs`, `crates/desk-confine/tests/profile.rs`,
`crates/desk-core/tests/confine.rs`.
