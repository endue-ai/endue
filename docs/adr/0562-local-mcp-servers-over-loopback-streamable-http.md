---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Local MCP servers over loopback Streamable HTTP

## Context and Problem Statement

[ADR 0560](0560-local-mcp-servers-are-managed-live-from-settings.md) manages local MCP servers that the
desk starts as programs (stdio). Many MCP servers instead run on their own as a local web service and
speak Streamable HTTP, and Claude, VS Code and Codex list them by URL. How does the desk connect to
such a server without opening a way to the network or to services the person did not approve? (#1245)

## Decision Drivers

* The person approves exactly which local service a server is, as they approve a command line
* Nothing leaves this computer, and no other process can redirect the desk elsewhere
* One registry and one gate: the tools are `mcp.<id>.<tool>` commands, as for stdio
* The same supervision as stdio: live on and off, one failure leaves the others alone

## Considered Options

* Plain http on `127.0.0.1` or `localhost` only, approved as `net:fetch` of its host and port.
* Any http(s) URL, approved per host.
* Leave web servers out until remote connectors are designed.

## Decision Outcome

Chosen option: loopback only, because it covers servers people run on their own computer and keeps the
desk off the network; remote servers are connectors, a separate design.

* **Bridge.** A device server has a `command` (with `args`, `env`) or a `url`, never both
  (`McpLoopbackUrl`: `http://127.0.0.1` or `http://localhost`, optional port and path, no credentials).
  `mcp.save` refuses anything else as `invalid_value`; `mcp.previewImport` drafts loopback `http`
  entries with their `url` and leaves remote, `sse` and header-sending ones `unsupported`.
* **Approval.** Turning it on asks `net:fetch` for `127.0.0.1:<port>` or `localhost:<port>` for the
  caller `mcp:<id>`; the approved setup includes the URL, so a changed URL asks again, and removal gives
  the grant back.
* **Transport.** `desk_mcp_client::http::Link` sits under the same `Connection` as stdio. Each message is
  POSTed with `Accept: application/json, text/event-stream`; a JSON body or a request-scoped SSE stream
  is read as the reply. The `Mcp-Session-Id` the server gives and the agreed `MCP-Protocol-Version` go
  with later requests. Notifications are sent in order; each request on its own thread. The client
  connects to `127.0.0.1` even for `localhost`, uses no proxy and follows no redirect. A request that
  cannot be delivered fails at once and ends the connection; a 404 on a session ends it too. Turning
  the server off sends `DELETE` with the session id.
* **Settings.** Add server takes the URL in the command field; rows show the URL.

### Consequences

* Good, because local services work like programs: approved, supervised, live.
* Good, because there is no path from an MCP entry to a remote host.
* Bad, because a server that needs an auth header cannot be used yet (keychain credentials come next),
  and legacy HTTP+SSE servers are not spoken to.
* Neutral: server-sent notifications outside a request (the standing GET stream) are not listened to,
  so a web server's changed tool list is seen at its next connection.
