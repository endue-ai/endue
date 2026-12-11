---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# MCP servers are imported from other apps by preview

## Context and Problem Statement

[ADR 0560](0560-local-mcp-servers-are-managed-live-from-settings.md) let a person add local MCP servers
in Settings by typing each command line. Most people who use MCP already listed their servers in
Claude Desktop, Claude Code, VS Code, Cursor or Codex. Retyping them is slow and error-prone, and the
files often hold secrets in `env` values. How does the desk bring those servers in without reading more
than it needs, keeping secrets, or running anything the person did not approve? (#1231)

## Decision Drivers

* Read only the file the person names; never an arbitrary path from a caller
* Never answer, copy or store a variable's value: the device file keeps names only (ADR 0560)
* Importing adds nothing that runs: each server still waits for the approval of its command line
* An import is repeatable: the same file twice adds nothing new
* No id clashes with what `init.yaml` or this device already holds

## Considered Options

* `mcp.previewImport` reads one known file per app and answers drafts; importing is `mcp.save`.
* One `mcp.import` that writes every server it finds.
* Let the person paste a configuration's JSON into Settings.

## Decision Outcome

Chosen option: preview, then `mcp.save` of what the person ticks, because it reuses the save path and
its approval, and the person sees every command line before anything is kept.

* **Bridge.** `mcp.previewImport { source }`, `source` one of `claude-desktop`, `claude-code`,
  `vscode`, `cursor`, `codex`, under `connector:manage`; `agent:` and `mcp:` callers are refused as for
  the other `mcp.*` methods. It answers `found`, the `file` (with `~` for home), the device `revision`
  and at most 64 drafts: `name`, suggested `id`, `status` (`new`, `same`, `unsupported` with a `reason`),
  command line, `env` names and `values`, the names whose values the file writes.
* **Files.** Claude Desktop `<app data>/Claude/claude_desktop_config.json`; Claude Code `.claude.json`
  (top-level `mcpServers` only, inside `$CLAUDE_CONFIG_DIR` when set); VS Code `<app data>/Code/User/mcp.json`
  (`servers`, commented JSON); Cursor `~/.cursor/mcp.json`; Codex `$CODEX_HOME/config.toml`
  (`[mcp_servers.*]`, `env` keys and `env_vars`). Files over 4 MB or that do not parse are `invalid_value`.
* **Values.** A value that only hands on the same variable (`${NAME}`, `${env:NAME}`) is not a value. Any
  other is named in `values`; the imported entry passes the variable by name from the desk's environment.
* **Ids.** A name becomes an id (lowercase, `-`, starting with a letter, at most 32). A launch this device
  or `init.yaml` already holds is `same` with that id; an id held for something else gets `-2`, `-3`, ….
* **Remote servers.** `http`, `sse` and `url` entries are `unsupported` until loopback HTTP lands.
* **Settings.** "Import from another app" under Local MCP servers: pick the app, see the drafts, tick and
  import. Imported servers are saved off; the person turns each on to approve it.

### Consequences

* Good, because existing setups come over in a few clicks, and no secret enters the desk's files.
* Good, because the trust path is unchanged: every import is an ordinary `mcp.save`.
* Bad, because a server that needs a secret value fails until the variable is set in the desk's
  environment; keychain credentials are a later increment.
* Neutral: project files (`.vscode/mcp.json`, `.mcp.json`, Claude Code per-project servers) and VS Code
  `inputs` prompting are left for later.
