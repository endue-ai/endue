# Local MCP connections

Implementation proposal for [ADR 0423](adr/0423-manage-local-mcp-connections.md).

## What a person does

In **Settings → Connections → Local MCP servers**, choose **Add server** or **Import configuration**. A
preview shows the source, the resolved executable and its arguments or the endpoint, the working folder,
credential names and any unsupported fields. Saving a draft only records the selection.
**Connect and list tools** explains the execution mode and asks for local approval. It then opens the
connection and shows what the server actually offers.

For example, someone who already has a notes program and a local catalogue service could select the
following JSON. The paths and port are illustrative.

```json
{
  "mcpServers": {
    "notes": {
      "command": "/opt/local/bin/notes-mcp",
      "args": ["--root", "/work/notes"]
    },
    "catalog": {
      "type": "http",
      "url": "http://127.0.0.1:4317/mcp"
    }
  }
}
```

The person selects the notes search tool for Eris and can accept its read-only claim. A request to find a
note then uses `mcp.notes.search`. An enabled deletion tool shows the existing action approval with the
target and arguments. The review explains that the selected conversation provider may receive tool
descriptions, arguments and results. The connection detail shows the transport, negotiated revision, tool
count, latest error and a retry action. Turning off `notes` stops the owned program. Turning off `catalog`
detaches Desk from the running service.

## Where the code belongs

```mermaid
flowchart LR
    Settings["Settings / selected configuration"] --> Core["desk-core · definitions and grants"]
    Core --> Host["desk-mcp-client · supervisor"]
    Boot["desk-boot"] --> Host
    Host -->|stdio| Child["Owned child process"]
    Host -->|Streamable HTTP| Service["Loopback service"]
    Host -->|register selected tools| Cmd["Core command registry"]
    Caller["Eris / Desk apps / external agents"] -->|existing command gate| Cmd
    Cmd -->|approved invocation| Host
```

| Owner | Present in Desk | Proposed change |
| --- | --- | --- |
| `desk-core` | Owns caller identities, `cmd.tools`, invoke/run, approvals and history. | Own device definitions, reviewed targets, tool policy and status. Enforce decisions at discovery **and** dispatch. |
| `desk-mcp-client` | Launches stdio, negotiates four handshake revisions, lists tools across pages, registers them, calls them and handles changes or process exit. | Reconcile individual connections live. Add version-aware transports, bounded work and stable tool mappings. |
| `desk-boot` | Reads `mcp.servers` on the first ready signal. Edits take effect on the next start. | Keep one supervisor for the desk lifetime. Feed it validated definition and grant changes after startup. |
| Settings and Permissions | Connections already has a settings panel. Permissions shows grants and action approvals. | Add the local-server section and reuse the existing permission dialog, revocation and invocation history. |
| `desk-mcp` | `endue mcp` lets another client use Desk as an MCP server. | Its clients see the commands their existing agent identity can access. Detect an import of `endue mcp` pointing back to this same desk and explain the loop. |

The supervisor subscribes to desired state from `desk-core` and reports observed state back through a narrow
Rust interface. The dependency runs from `desk-mcp-client` to `desk-core`. Each server works independently
of the desk's ready signal and the other servers' calls.
[Current client](../crates/desk-mcp-client/README.md) · [Boot wiring](../crates/desk-boot/src/mcp.rs) ·
[Command contract](../specs/bridge/v0/README.md) ·
[External client entry point](../crates/desk-mcp/README.md)

## Configuration, identity and import

| Input | How Desk treats it |
| --- | --- |
| `init.yaml`, `mcp.servers.<name>` | Keep the current stdio shorthand, variable names, caller `mcp:<name>` and startup intent. The file belongs to its author. Valid edits or sync updates reconcile live. A broken edit retains the last valid definition and reports its source. |
| Settings or an external client's file | Save selected entries as device-owned definitions in a versioned `mcp-local.json` in the app data directory. Opening a reviewed connection restores it on later starts. Turning it off persists, including for an init entry. Removing a device entry releases its owned credentials. For an init entry, Settings offers disable and the source location. |
| External formats | First accept `mcpServers` JSON used by Claude Desktop/Code. Add VS Code `servers` JSON/JSONC and Codex `[mcp_servers.<name>]` TOML as adapters to the same draft. Accept installed executables and explicit argument arrays, including Node, Python or package launchers. |

**Find existing configurations** is a user action over known client locations. A file picker also accepts a
project file. Preview parses only the server sections, reads no unrelated credential stores and launches no
commands. Resolve a project folder explicitly. An unsupported transport, dynamic variable, source sandbox
restriction, or tool allowlist that cannot be preserved leaves the entry awaiting review. A package launcher
that can fetch software is identified in the launch review.
[Claude configuration](https://code.claude.com/docs/en/mcp) ·
[VS Code configuration](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) ·
[Codex configuration](https://developers.openai.com/codex/mcp/)

The lowercase server ID follows the existing init schema. Its display label can change independently. One
effective registry combines init and device entries. Reimport of an identical definition is idempotent. A
different definition using an occupied ID requires a new ID or an explicit replacement. A collision
introduced by sync withdraws the ambiguous route until resolved. One connection's error leaves the rest
available. [Init contract](../specs/init/v0/README.md)

Resolve a stdio executable using the GUI process's search path and show its resolved path. Pass the argument
array directly, preserving spaces and literal characters. A Windows launcher that needs a wrapper names it
in the review. A missing executable shows which command Desk tried and lets the person choose the installed
program.

For init v0, propose keeping `command` as the stdio discriminator and adding an alternative entry such as
`{"transport":"streamable-http","url":"http://127.0.0.1:4317/mcp"}`. The two shapes are mutually exclusive.
Device records add an instance ID, a device or selected-workspace scope, and credential references. HTTP
authentication bindings stay on the device. External files supply snapshots. Reimport previews a diff
against the saved definition.

## Permissions and storage

- **Connecting.** A local approval binds the server ID and instance to the transport, execution mode,
  resolved executable, ordered arguments, working folder and environment binding names and sources. For HTTP
  it binds the full normalized endpoint and header bindings. Trust applies to that launch description.
  Interpreters and package launchers can load code that changes independently. Recheck the definition before
  opening it or publishing tools. For stdio, honor the existing `proc:spawn` grant, and for HTTP, a
  host-scoped `net:fetch` grant. The same human review can satisfy the underlying grant and the binding.
  Existing command-only grants require one review on upgrade.
- **Running tools.** Discovery populates a private inventory. Register only tools selected for use. Save the
  original wire name, public ID and digest of the reviewed tool contract, including its description, schemas
  and effect hints. New or materially changed tools await review. Read-only handling requires both the
  server hint and the person's trust for that tool. Other enabled tools use the existing per-action approval
  for agents. Check the original caller's grants, agent allowlist and publication on direct-ID calls too. A
  project-bound connection additionally requires a verified matching workspace at discovery and invocation.
- **Credentials.** An inherited environment variable is passed by its approved name. An imported literal
  environment or authentication header value can be saved through an explicit OS keychain binding. Persist
  only opaque references. Keep secrets out of command arguments, URLs, sync, status, run previews and logs.
  Flag inline credentials for remapping. A missing or locked keychain gives an actionable credential state.
  Redact credential bindings before returning a preview. Record diagnostic categories by default, with
  bounded, redacted server stderr available to the person.
  [OS keychain interface](../crates/desk-sys/src/keychain.rs)
- **Persistence.** The device file stores desired connections, enablement, stable tool IDs and local
  policies. The permission engine remains authoritative for grants. Save revisions atomically and reject
  stale edits. Stage new keychain entries before committing their references and clean abandoned or
  superseded entries. Removal or replacement invalidates prior instance approvals. A secret rotation within
  the same binding can be applied by reconnecting.
- **Execution boundary.** Review states plainly that native stdio runs with the OS user's rights, including
  access outside its working folder. ADR 0002 defines a future VM runner with explicit folder mounts.
  Switching execution mode requires review. Applications that need the host OS can use the explicitly
  approved native mode. [VM decision](adr/0002-mcp-tools-in-a-lightweight-vm.md) ·
  [VM implementation status](../crates/desk-vm/README.md)

## Runtime contract

These are proposed bridge operations for the trusted Settings surface. Implementation starts with versioned
schema and permission vectors. Management operations and credential entry are person-owned. Agent-facing
tool execution continues through the existing command registry.

| Operation | Contract |
| --- | --- |
| `mcp.list` / `mcp.get` / `mcp.changed` | List redacted connection summaries. Get one connection's source, desired revision, phase, negotiated version, error reason and paged inventory with per-tool choices. Events carry the server ID and a monotonic sequence even when only runtime status changes. A missed event triggers a fresh snapshot. |
| `mcp.previewImport` / `mcp.save` | Produce a short-lived local draft from a selected source or manual input. Validate the selected batch before publishing it atomically. Save definitions and tool policy against the expected revision. Preview reads the configuration offline. |
| `mcp.setEnabled` / `mcp.refresh` | Reconcile one instance. Enabling reviews the target when needed. Disabling withdraws its commands immediately. Refresh retries an enabled, approved connection or lists its capabilities again. A disabled connection must first be enabled. |
| `mcp.remove` | Remove a device-owned definition and invalidate its approvals and credential references. Init-owned entries can be disabled locally. |

Opening a connection progresses from disabled or awaiting approval to connecting and ready. Transient exits
can enter retry backoff. A denied grant, invalid definition, unavailable credential or incompatible revision
waits for a user action. Keep a bounded retry budget, queue and number of in-flight calls per server. Each
activation gets a new generation. Disabling, revoking or replacing invalidates that generation before
cleanup. Late grants, replies or tool listings cannot republish it. Reap only Desk-owned process trees. Shut
down only Desk's requests on a loopback service.

Publish a complete tool inventory atomically after bounded pagination and validation. Keep the existing
50-page limit and 16 MiB stdio frame ceiling, and apply an aggregate byte and time budget to each inventory
refresh. Quarantine a tool with an invalid schema and show its reason alongside the usable tools. Preserve
existing unambiguous IDs. Keep a durable mapping from raw tool name to public ID so two names that normalize
alike cannot exchange approvals when list order changes. On migration, ambiguous legacy IDs with no recorded
mapping are retired and their tools reviewed under fresh IDs. A catalogue refresh failure can show the last
inventory as stale while dispatch waits for a verified route.

An invocation carries the command invocation ID, caller, connection generation and chosen raw tool. Validate
arguments, then settle the invocation once. Honor cancellation and deadlines, bound result size, and treat
server descriptions and results as untrusted content. After a lost reply report that the outcome is unknown.
Never automatically replay a dispatched tool call. This covers writes whose side effects may already have
happened. Run history records the caller, tool, duration and outcome.
[Existing invocation and approval flow](../crates/desk-mcp-client/src/host.rs)

## Wire compatibility

| Connection | Interoperability target |
| --- | --- |
| Child stdio | UTF-8 newline-delimited JSON-RPC. Use `server/discover` for 2026-07-28 and the specified legacy fallback to `initialize` / `notifications/initialized` for the four revisions Desk already supports, from 2024-11-05 through 2025-11-25. Use the negotiated revision's metadata and capabilities. |
| Loopback Streamable HTTP | Use the exact confirmed HTTP(S) endpoint. Accept literal loopback or `localhost` resolving exclusively to loopback and pin the connection to a validated address. Bypass external proxies, reject redirects and URL credentials. Handle JSON and request-scoped SSE replies. Honor required HTTP and body metadata for the selected revision. Legacy Streamable HTTP starts at 2025-03-26. Authentication failures surface as such. |
| Tool inventory | Fetch tools only if advertised. Consume legacy `notifications/tools/list_changed` or the modern `subscriptions/listen` mechanism when available. Manual refresh always works. Resource-only and prompt-only servers report their advertised capabilities even before those features are enabled. |

Only discovery and listing are used to establish compatibility. Modern requests carry the protocol version
and client metadata per request. A recognized modern version error negotiates another supported modern
revision. Legacy session IDs, when issued, belong to that connection and endpoint. Remote endpoints,
historical HTTP+SSE-only servers and interactive server requests are reported as unsupported by the first
release.
[Current version and compatibility](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning)
· [Transports](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports) ·
[Legacy lifecycle](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle)

## Implementation order and acceptance

Increment 1 landed as [ADR 0560](adr/0560-local-mcp-servers-are-managed-live-from-settings.md) (#1212):
`mcp.*` on the bridge, `mcp-local.json`, the supervisor and the Settings section, stdio only.
Importing from Claude Desktop, Claude Code, VS Code, Cursor and Codex landed as
[ADR 0561](adr/0561-mcp-servers-are-imported-from-other-apps-by-preview.md) (#1231): `mcp.previewImport`
reads one known user file per app, answers drafts without any value, and importing is `mcp.save`.
Loopback Streamable HTTP (`url` on `127.0.0.1` or `localhost`, `net:fetch` approval) landed as
[ADR 0562](adr/0562-local-mcp-servers-over-loopback-streamable-http.md) (#1245).
Per-tool choices (`mcp.tools`, `mcp.setTool`, tools kept off per server) landed as
[ADR 0563](adr/0563-the-person-picks-which-tools-of-a-local-mcp-server-are-commands.md) (#1248).
Secrets in the OS keychain (`mcp.setSecret`; variables for programs, headers for web services) landed as
[ADR 0564](adr/0564-local-mcp-server-secrets-live-in-the-os-keychain.md) (#1250).
Resources and prompts, read by the person in Settings (`mcp.resources`, `mcp.readResource`, `mcp.prompts`,
`mcp.getPrompt`; not commands), landed as
[ADR 0566](adr/0566-the-person-reads-a-local-mcp-servers-resources-and-prompts.md) (#1252).

| Increment | Evidence required |
| --- | --- |
| 1. Device registry, live stdio and Settings | Start with init/bridge schema vectors and codegen. An existing init fixture preserves its ID after a one-time review. Importing the same JSON twice spawns nothing. Connect once, find and call a selected tool as Eris, disable it during a call, and confirm it is absent after restarting Desk. A changed argv or key binding asks again. |
| 2. Local compatibility | Interoperate with independent SDK fixtures on legacy and modern stdio and loopback HTTP, including JSON and streamed replies. Two servers can provide `search`. A crash leaves the other usable. A rejected redirect or missing secret sends no credential. A resumed connection cannot replay a write. Cover GUI PATH and spaces on macOS, Windows and Linux, keychain unavailability, and VS Code/Codex import fixtures. |
| 3. Additional MCP features | Present `resources/list` and `resources/read` as user-selected context, and `prompts/list` and `prompts/get` as user-invoked templates. Indexing and sync require the explicit endue connector profile and its grants. Add VM execution when the backend can enforce the reviewed mounts. [Connector profile](../specs/connector/v0/README.md) |

Cross-cutting fixtures cover reordered colliding tool names, stale edits, revoke during approval, late
replies after replacement, repeated register/refresh, a self-referential Desk entry, an unselected tool
invoked by ID and a project tool requested outside its workspace. Extend the existing real-core and stdio
fixture tests. [Core fixtures](../crates/desk-mcp-client/tests/core.rs) ·
[Protocol fixtures](../crates/desk-mcp-client/tests/session.rs)
