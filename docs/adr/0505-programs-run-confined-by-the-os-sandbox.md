---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Programs agents start run confined by the OS sandbox, per process, macOS first

## Context and Problem Statement

ADR 0002 chose one lightweight Linux VM for MCP tools, and `crates/desk-vm` is still empty. Until
now an MCP stdio server ran with the OS user's rights (ADR 0423): it could read every file, reach
every host, open the keychain and talk to the desk's own socket. Before any routine runs a program
unattended (#1094, ED-23), what a server or a command can touch has to rest on the OS, not on trust.
What confines it, and what can each choice not do?

## Decision Drivers

* The OS enforces it: a refused read, write or connection fails in the process, children included
* Its reach is the grants the person already sees and revokes, nothing new to learn
* Starting a server costs no more than starting a process
* A refusal is heard, with its path or host, so the person can allow it

## Considered Options

* The VM of ADR 0002 for every server
* An OS sandbox per process: Seatbelt on macOS, then Landlock and seccomp on Linux, AppContainer
  on Windows
* No confinement, a permission prompt only

## Decision Outcome

Chosen option: "an OS sandbox per process", macOS before Linux before Windows, because a VM costs
start time and memory for every server and still needs its own image, while the sandbox confines an
existing binary as it is. The VM stays the answer for installs nobody vouches for.

* **Crate.** `desk-confine` writes the profile, runs the proxy and hears refusals. `desk-vm` stays
  an empty shell for the VM.
* **macOS.** `/usr/bin/sandbox-exec -p <profile>`, the mechanism Codex and Claude Code use. The
  profile denies everything, then allows the system folders a program needs to start, its own
  install folder, its caller's `fs:read` and `fs:write` grants (`~` written out) and a temporary
  folder of its own (`TMPDIR`, and the npm and XDG caches there, so `npx` servers start without a
  home grant). File metadata stays readable everywhere, as in those sandboxes. The keychains, the
  desk's folder and its socket are denied after every allow, so no grant lifts them; the security
  server is not among the system services it may look up.
* **Hosts.** The sandbox lets the process connect only to a local proxy the desk runs for it
  (`HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`, `NODE_USE_ENV_PROXY`). The proxy takes CONNECT and
  plain HTTP, and lets a host through when a `net:fetch` grant names it or a `net:connect` grant
  names it with the port, asked at each connection so a revoke counts at once. A name that leads to
  this computer's own address is asked about once more, as that address: whoever answers for a
  granted name could otherwise point it at a service only this computer was meant to reach. A
  program that ignores the proxy variables reaches nothing.
* **Refusals.** The proxy reports a refused host; the system log (`log stream`, filtered by the
  profile's tag) a refused path. Both go to the `perm` log as `denied` with `confined: true`, its
  target and the scope that would allow it, and the permissions window lists them with Allow,
  which grants that scope for always.
* **Unconfined.** `proc:spawn` gains `unconfined`. A server that fails to start or to shake hands
  confined asks once, on the usual card, which says it will run with the person's full rights; a
  grant of it covers a plain spawn and never the reverse. Without it the server stays off.
* **Elsewhere.** Linux and Windows confine nothing yet. Amended by ADR 0691: the server no longer
  starts as before there; it asks on the same card whether it may run unconfined, waits for the
  answer, and stays off without a yes.
* **This task** confines MCP stdio servers. The Terminal's `run`, local agents' work runs and
  native apps follow in #1148 through the same crate. What the person runs in a terminal
  themselves is never confined.

### What each cannot do

* The sandbox cannot filter hosts by name (only addresses and ports), so names need the proxy; it
  cannot hide a file's existence or size (metadata stays readable); `sandbox-exec` is deprecated by
  Apple, though the system's own services still use the same profiles.
* The VM isolates the kernel too and works for any binary the same way on every OS, but it costs
  memory and start time for every server, a downloaded image, and latency on every call.

### Consequences

* Good, because a server reaches only what the person granted it, and a revoke of a host counts at
  once.
* Good, because a refusal tells the person what it wanted and offers to allow it.
* Bad, because most servers need a grant or two before they work (a registry host, a folder), and
  learn that from a refusal.
* Bad, because a folder grant counts from the next start: the profile is fixed when it starts.
* Bad, because only macOS is confined until the Linux and Windows tasks land.

### Confirmation

`crates/desk-confine/tests/macos.rs` starts a fixture confined and shows a read, a write and a
connection outside its grants refused, inside allowed, and a child confined too; the MCP fixture
server passes its tests confined on macOS (`crates/desk-mcp-client/tests/confined.rs` and the
existing `core.rs`, which now run confined there). The profile, the proxy and the log parser are
tested on every system.

## More Information

Amends [ADR 0002](0002-mcp-tools-in-a-lightweight-vm.md) and
[ADR 0423](0423-manage-local-mcp-connections.md). Issues #1123 and #1148, epic #1094. Amended by
[ADR 0691](0691-where-nothing-confines-an-agents-program-waits-for-the-person.md) (#1333).
