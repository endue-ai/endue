---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Local MCP server secrets live in the OS keychain

## Context and Problem Statement

Local MCP servers ([ADR 0560](0560-local-mcp-servers-are-managed-live-from-settings.md)) get variables
from the desk's own environment by name, and local web services ([ADR 0562](0562-local-mcp-servers-over-loopback-streamable-http.md))
get no headers at all. A desk started from the Finder has no tokens in its environment, and the configs
imported from other apps ([ADR 0561](0561-mcp-servers-are-imported-from-other-apps-by-preview.md)) hold
tokens as plain values the desk refuses to copy. Where does a server's token live? (#1250)

## Decision Drivers

* No secret in `mcp-local.json`, `init.yaml`, logs, answers or the approval text
* The OS keychain, as for account tokens (ADR 0239) and database passwords (ADR 0311)
* The person approves which secrets a server gets, not their values
* A rotated value takes effect without a restart or a new question

## Considered Options

* `mcp.setSecret` into the OS keychain; the device file keeps names only.
* The connector secrets file (`secrets.json`, plain text, 0600).
* Keep relying on the desk's environment.

## Decision Outcome

Chosen option: the OS keychain, because it is where the desk already keeps secrets it must hold, and a
plain-text file is what ADR 0036 means to leave.

* **Bridge.** `mcp.setSecret { id, name, value? }` keeps or forgets one; `mcp.list` answers `secrets`
  (names). Person-only, `connector:manage`; `unsupported` without a keychain.
* **Kinds.** For a program a secret is a variable (no `-` in its name) and overrides an inherited one;
  for a local web service it is a header sent with every request, `DELETE` included.
* **Storage.** Keychain account `mcp/<id>/<name>` under the desk's service. `mcp-local.json` keeps
  `secrets: { <id>: [names] }` and `secretStamps`, bumped with each value change. Removing a device
  server deletes its values.
* **Supervisor.** `McpDesired` carries the names and stamp, so a change reconnects the server. The names
  are part of the approved setup, so a new or removed name asks again; a new value does not. The server
  thread reads values with `Core::mcp_secret` just before it starts; one that cannot be read fails the
  server with a reason naming the secret. `ServerConfig.secrets` holds values in a `Secret` whose
  `Debug` hides them.
* **Settings.** Each server row has **Secrets**: the names, a name and password field, Remove.

### Consequences

* Good, because tokens never touch the desk's files or the environment it was started with.
* Good, because rotation is one field and a reconnect.
* Bad, because a keychain that asks the person (or is locked) can hold up a server's start.
* Neutral: importing the values other apps' files hold into the keychain is a later step.
