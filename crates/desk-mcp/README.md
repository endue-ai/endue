# desk-mcp

An MCP server for the running desk (ADR 0086): Claude Code, Claude Desktop, an IDE or any MCP client
starts `endue mcp` and reaches every app through the desk socket (`crates/desk-ipc`). Layer: Rust core.

## Tools and resources

- `list-apps`, `list-commands`: every app with the commands it provides now, args schemas, which
  are `irreversible`; filter by app or words. Read as `cli`.
- `run-command`: run any app's command and wait for its answer. `call-bridge`: any bridge method
  (`data.query`, `catalog.get`, `fs.read`...), with `params.scope` where `specs/bridge/v0` asks for one.
- `--app <id>` (repeatable, `*` for all, `desk` for the runtime's): a tool per command, named after
  its id with dots as underscores (`endue_git_status`), its args schema as input.
- Resources `desk://apps` and `desk://apps/<id>`; `list_changed` when commands or apps change.

Every call runs as `agent:<id>` (`--agent`, default `mcp`): the first use asks the person in endue, an
irreversible one waits for approval, `agents.<id>.allow` in init.yaml caps it, and
`desk perm log --agent <id>` shows it.

## Public API

`serve(input, output, Options { agent, apps, socket })`, `Options::default()`, `PROTOCOL_VERSIONS`
(2025-11-25 back to 2024-11-05), `SERVER_NAME`, `DEFAULT_AGENT` and the four tool names.

## Use it

```bash
cargo install --path crates/desk-cli --locked      # installs endue and the desk compatibility command
claude mcp add endue -- endue mcp --agent claude-code --app endue.git
```

Other clients: `{ "mcpServers": { "endue": { "command": "endue", "args": ["mcp", "--agent", "ide"] } } }`.

## Testing

`cargo test -p desk-mcp`: `tests/protocol.rs` (handshake, JSON-RPC errors, no desk), `tests/tools.rs` and
`tests/changes.rs` on a real `Core` behind a real socket with two apps.
