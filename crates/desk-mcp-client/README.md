# desk-mcp-client

endue as an MCP client (ADR 0098): the MCP servers a person lists in init.yaml (`mcp.servers`) start
over stdio, each as the caller `mcp:<name>`, and every tool becomes the agent command
`mcp.<name>.<tool>` (ADR 0088). Layer: Rust core. A server runs confined to what `mcp:<name>` was
granted where the system can confine it (ADR 0505, macOS now); elsewhere its log says "no isolation".

## Public API

- `Supervisor::attach(&core, home)` (ADR 0560): runs what `Core::mcp_desired` says for the desk's life,
  follows `Core::mcp_watch`, starts, stops and restarts servers live, gives back a removed server's
  approval, and reports each server's state with `Core::mcp_report`. The app uses it. A server saved
  with a `url` is a local web service: it asks `net:fetch` of its host and port and speaks Streamable
  HTTP through `http::Link` (127.0.0.1 only, no proxy, no redirect; ADR 0562).
- `Host::attach(&core, configs(&core.init()), home)`: one thread per server. It asks `perm.request`
  for `proc:spawn` of the command (for always), starts the server, registers its tools, answers each
  `cmd.invoked` with a tool call, registers again on `tools/list_changed`, and stops when the grant is
  revoked, the server exits or the host is dropped. Its stderr and what happens go to `log.write`.
- `Server::spawn(config, cwd, confine, log)`: the process, under the sandbox when `confine` is given
  (refusals go to the `perm` log; one that cannot start confined asks for `proc:spawn` with
  `unconfined`), with a cleared environment: the MCP SDKs' defaults (HOME, LOGNAME,
  PATH, SHELL, TERM, USER; the Windows set) plus the variables `env` names. `stop` closes, waits, kills.
- `Connection` (JSON-RPC over newline-delimited JSON) and `Session` (`initialize` in 2024-11-05 to
  2025-11-25, `tools/list` pages, `tools/call`). The client answers `ping` and declares no capabilities.
- `tools::commands`: tool → `cmd.register` params (ids, read-only from `readOnlyHint`, the input
  schema when it compiles); `tools::answer`: a result → `cmd.answer` params, `isError` a failure.

The core makes an `mcp:` provider's commands irreversible unless read-only, and keeps it to its own ids
(`crates/desk-core/src/core_tools.rs`). The app attaches the servers at the first ready line
(`crates/desk-boot/src/mcp.rs`).

## Tests

```bash
cargo test -p desk-mcp-client
```

`tests/fixture/server.rs` is a small MCP server (the `desk-mcp-fixture` binary, tests only).
`tests/session.rs` drives it over stdio; `tests/core.rs` attaches it to a real `Core` (tools, calls,
grants, a changed tool list); `tests/confined.rs` covers confinement; `tests/http.rs` loopback HTTP.
