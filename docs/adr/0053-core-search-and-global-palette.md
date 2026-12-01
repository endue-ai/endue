# 0053. Core-owned search documents and an OS-level palette

Date: 2026-11-01

Status: Accepted. Since 2026-11-21 `search.open` opens only a document in its default application
and shows anything else in the file manager, and only shows it for an agent or an MCP server.

## Context

The command palette can list commands, but people also need to find app data, launch apps,
and find files and applications while another application has focus. App stores are private;
search must not implicitly expose credentials or implementation state from those stores.

## Decision

Add four bridge primitives. `search.replace` atomically replaces the installed caller's explicitly
published documents, with a per-app size budget. `search.query` reads those documents and UI
app launchers under `search:read`. Disabled apps' documents are excluded. `search.system`
queries the host index under `search:system`; `search.open` accepts only a short-lived result id issued
to that caller. Native paths are not accepted as open requests. Source processes have time and output
bounds, and search runs outside the UI thread.

The existing `desk.palette` app remains the search/picker UI. A separate Tauri window hosts that
same sandboxed UI above other applications, embedded in the binary so installed apps cannot
impersonate the privileged native palette. It forwards calls under a fixed native-palette identity;
it does not mount another runtime or register duplicate app commands. The main runtime remains
alive when its window closes, and its registry handles app launch and document actions. Tray
Search/Open/Quit actions keep the app reachable if shortcut registration fails.

Apps publish through `ctx.search.replace` and register their own document-open command. Notes
publishes open documents; Eris publishes recent completed exchanges. Opening an Eris result does
not send a new brain turn. Private settings and arbitrary app storage are never indexed.

## Consequences

The palette works across Desk profiles and while the main window is hidden. macOS uses Spotlight,
Windows uses Windows Search, and Linux requires a populated `locate` database. Search coverage
follows each OS index and its privacy settings. A missing index is reported while other sources
continue to work. Default shortcuts preserve the OS's existing Spotlight binding.

An app must explicitly publish searchable records and keep them current or clear them. The core
persists the index, limits it to 500 documents / 4 MiB per app, and omits records when the app is
disabled. Unindexed data is intentionally absent. The SDK and native shell use the same public bridge
contracts, generated from `specs/`.
