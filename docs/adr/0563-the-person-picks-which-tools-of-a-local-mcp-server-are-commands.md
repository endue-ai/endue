---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# The person picks which tools of a local MCP server are commands

## Context and Problem Statement

Since [ADR 0560](0560-local-mcp-servers-are-managed-live-from-settings.md) every tool a local MCP server
lists becomes a command `mcp.<id>.<tool>` that Eris and agents may ask to run. A server often offers
tools a person does not want an agent near (deleting, sending) beside ones they do, and many tools crowd
an agent's turn (32 tools per turn). How does a person keep a server but leave some of its tools out? (#1248)

## Decision Drivers

* The choice is the person's, made where they manage the server
* It holds for `init.yaml` servers without writing `init.yaml`
* A tool left out is no command at all, so no agent and no gate path reaches it
* No new approval for the server itself

## Considered Options

* Keep the tools turned off per server on this device; a tool the server adds later starts on.
* Keep the tools turned on (an allowlist); a new tool starts off.
* Per-agent tool lists.

## Decision Outcome

Chosen option: tools turned off, because a server's tools work as before unless the person says
otherwise, and a server update that adds a tool needs no visit to Settings. Review of new or changed
tools (contract digests) is a later increment and can start new tools off then.

* **Bridge.** `mcp.tools { id }` answers the tools listed at the latest connection (`name`, `title`,
  `description`, `readOnly`, `enabled`); `mcp.setTool { id, tool, enabled }` keeps the choice. Both take
  `connector:manage` and refuse `agent:` and `mcp:` callers.
* **Device file.** `toolsOff: { <id>: [wire names] }` in `mcp-local.json`; removed with its device
  server; a choice for a tool not listed now is kept.
* **Supervisor.** `McpDesired.tools_off` is part of what a server is started as, so a change reconnects
  it; the approved setup is unchanged, so the person is not asked again. The server thread reports what
  it lists with `Core::mcp_inventory` and registers only the tools left on.
* **Settings.** Each server row has **Tools** with a switch per tool and how many are on.

### Consequences

* Good, because a person can keep a useful server without its risky tools, and trim what agents see.
* Bad, because a change reconnects the server, which is brief but drops calls in flight.
* Neutral: the inventory lives for the running desk; a server not connected since start lists none.
