---
status: accepted
date: 2026-11-30
decision-makers: Team endue
---

# Desk manages local MCP connections

## Context and Problem Statement

Desk already starts the stdio servers named in `init.yaml` and offers their tools as commands. A person with
an installed server or a service already listening on localhost needs to connect it from Settings, see what
Eris can call and disconnect it while the desk is running.
[ADR 0098](0098-desk-attaches-mcp-servers-as-callers-of-their-own.md)

## Considered Options

- Package every existing server as an endue app.
- Give Eris its own MCP client and tool catalogue.
- Extend the existing desk MCP client and use the core command registry for every caller.

## Decision Outcome

Extend `desk-mcp-client` with a supervisor for stdio children and loopback Streamable HTTP endpoints.
Settings imports a selected definition, shows exactly what will run or be contacted, and records the
person's device-local approval. The core publishes the selected tools under their existing
`mcp.<server>.<tool>` namespace. Eris, installed apps and external agents use the same command and
permission paths.

The approval covers the effective launch or endpoint definition. A changed target needs a fresh choice. A
server's read-only annotation becomes a suggestion the person can accept for a particular tool. A stdio
child runs confined to its caller's grants where the system can confine it ([ADR 0505](0505-programs-run-confined-by-the-os-sandbox.md)),
and with the OS user's rights elsewhere. A service attached over HTTP owns its own process. [VM decision](0002-mcp-tools-in-a-lightweight-vm.md) ·
[Agent approvals](0367-agents-run-unasked-only-offered-commands.md)

### Consequences

A saved connection can be added, refreshed or revoked without restarting Desk. Existing `init.yaml` entries
and unambiguous command IDs carry forward. Previously granted launches need one local review because the old
grant recorded only the program. The design section to update when this ships is *기술 스택 장단점*, row *도구 앱*, in
the Korean structure guide. [Design and acceptance cases](../local-mcp.md) ·
[Structure guide](../ko/desk-structure.md)
