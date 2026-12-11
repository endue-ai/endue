---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# The person reads a local MCP server's resources and prompts

## Context and Problem Statement

Local MCP servers ([ADR 0560](0560-local-mcp-servers-are-managed-live-from-settings.md)) become desk
commands through their tools only. MCP servers also offer resources (files, notes, records read by URI)
and prompts (filled templates), and the supervisor drops both. How does the desk reach them, and who
reads them? (#1252)

## Decision Drivers

* Reach what a server offers without a second connection or a restart
* Keep agents on the command path (tools), where the permission gate and tiers already apply
* Bounded answers: a resource can be a large file

## Considered Options

* Four person-only bridge methods answered through the running session.
* Turn every resource and prompt into a command, like tools.
* Leave them out.

## Decision Outcome

Chosen option: four person-only methods, because they reuse the connection the supervisor already holds
and add no new path for agents.

* **Bridge.** `mcp.resources {id}`, `mcp.readResource {id, uri}`, `mcp.prompts {id}`,
  `mcp.getPrompt {id, name, arguments?}`, under `connector:manage`; `agent:` and `mcp:` callers are
  refused, like the rest of `mcp.*`. `not_found` for an unknown server, `unsupported` with the reason for
  one that is not ready or does not offer the capability; a server's own error is `invalid_value`.
* **Core.** A `McpReader` trait. The supervisor's server thread attaches one when the server is ready
  (`Core::mcp_attach_reader`) and detaches it when it stops; the core answers through it.
* **Client.** The reader sends `resources/list`, `resources/read`, `prompts/list` and `prompts/get` on
  the server's session, following `nextCursor` pages, with the capabilities the server declared at
  `initialize`. Both transports (stdio and loopback HTTP, ADR 0562) work the same.
* **Limits.** Text is cut at 256 KB on a character boundary and marked `cut`; a binary part is answered
  by its size only. A prompt's messages keep their role and their text parts, joined.
* **Settings.** Each server row has **Resources and prompts**: the lists, Show for a resource's text, and
  a form for a prompt's arguments that shows its messages.

### Consequences

* Good, because a server's notes and templates are visible without another app.
* Good, because agents gain no new reach: resources and prompts are not commands.
* Bad, because Eris cannot use a resource or prompt yet; that needs its own decision on tiers.
* Neutral: resource subscriptions and templates (`resources/templates/list`) are left for later.
