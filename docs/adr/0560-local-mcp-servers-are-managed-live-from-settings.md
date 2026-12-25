---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Local MCP servers are managed live from Settings

## Context and Problem Statement

[ADR 0423](0423-manage-local-mcp-connections.md) decided that Desk manages local MCP connections, and
[`docs/local-mcp.md`](../local-mcp.md) proposed the increments. Until now a person could only list stdio
servers in `init.yaml` (`mcp.servers`, [ADR 0098](0098-desk-attaches-mcp-servers-as-callers-of-their-own.md)),
and an edit took effect at the next start. For Eris to use the programs on this computer, a person needs
to add one, turn it on and off and remove it while the desk runs, and see whether it works. This is the
first increment (#1212): a device registry, live stdio, and a Settings section.

## Decision Drivers

* One registry and one gate: tools reach agents only as `mcp.<id>.<tool>` commands (ADR 0088, ADR 0098)
* Managing servers is the person's own act: no agent adds, turns on or removes one
* `init.yaml` belongs to its author and may sync: the desk never writes it
* Nothing runs without the person's approval of the exact command line
* One server's failure or pending question leaves the others alone

## Considered Options

* A new `mcp:manage` permission for the management methods.
* Reuse `connector:manage`, which Settings already holds for Connections.
* Keep editing `init.yaml` only, with a restart.

## Decision Outcome

Chosen option: reuse `connector:manage`, because ADR 0423 calls these connections and Settings →
Connections is where the person manages them; a second permission would add a grant with the same holder.

* **Bridge.** `mcp.list`, `mcp.save`, `mcp.setEnabled` and `mcp.remove` (`specs/bridge/v0/mcp.schema.json`)
  take `connector:manage`, and every `agent:` and `mcp:` caller is `permission_denied` whatever it holds.
  Each change reaches the holders as `mcp.changed`.
* **Device file.** `mcp-local.json` in the data folder, version 1: the servers saved here (label,
  command, arguments, names of variables, on or off) and the `init.yaml` servers turned off here, with a
  revision that refuses a stale save. A new server is saved off. No variable value is ever kept.
* **Supervisor.** `desk_mcp_client::Supervisor` runs for the desk's life. It reads `Core::mcp_desired`,
  hears each change on `Core::mcp_watch`, and starts, stops or restarts a server on its own thread. A
  restarted server waits until its last run has withdrawn its commands. Each thread reports `waiting`,
  `connecting`, `ready` (with its tool count), `off` or `failed` through `Core::mcp_report`; that state
  lives for the running desk only.
* **Approval.** Unchanged from ADR 0098: `proc:spawn` for the command and the stored command line. A
  changed command, argument list or variable list asks again; removing a server gives both back.
* **Settings.** Connections shows a "Local MCP servers" section: each server with its source, command
  line, state and tool count, a switch, Remove for a server saved here, and Add server.

### Consequences

* Good, because a server is added, turned off or fixed without a restart, and a failure says why.
* Good, because agents gain no new way in: the gate, the allowlist and approvals stay as they were.
* Bad, because an `init.yaml` server changed by a sync still waits for the next start or a switch in
  Settings; the supervisor follows the device file, not init.yaml edits.
* Neutral: importing other clients' configurations, loopback HTTP, per-tool choices, keychain
  credentials, resources and prompts remain later increments of ADR 0423.
