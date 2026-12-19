# desk-boot

The desk's composition root apart from any shell (ADR 0143): the core with its files, the start
record and safe mode (ADR 0061), crash reports, the start-up trace, the brains, the runtime's grants,
the apps, watchers, connectors and views, the desk socket, the MCP servers, and what the shell and
the boot report to the log (ADR 0431). The shell (`desktop/desk/shell`) starts the desk through it,
as the Tauri shell did until Stage 1 of #32 ended.

## Public API

- `boot(BootInput) -> Booted`: start the desk; `Booted` holds the core, the start, crash and trace
  state, the MCP servers, the core's addressed events for the shell to forward, and what must live.
- `events::payload(delivery)`: one `bridge://event` payload with its `to`.
- `ready::ready(status, …)`, `start::relaunch`, `Crash::record`/`take_last`, `Tracing::runtime`: what
  the runtime's own commands (`desk_ready`, `desk_relaunch`, `desk_crash`, `take_last_crash`,
  `desk_trace`) do.
- `grants::RUNTIME_CALLER` (`desk`) and `grants::grant_runtime`, its plain microphone among them (ADR
  0827); `grants::SYSTEM_SETTINGS`, the one app whose interface the runtime may read, to ring the
  desk's row there (ADR 0815).
- `brains::brains(data, home, account, keychain)`: Eris's brains; `brain_connections::OpenAiConnections`
  makes the person's connections `LocalBrain`s on `OpenAiCompatible`, keys read per request (ADR 0712).
- `report::Channel::{Boot, Shell, Compositor, WebHost}`, each with `info`, `warn` and `error`: a line
  for the log, said with `say`. It never waits for the disk. `about` names its subject, for the limit
  on lines that repeat, and `fatal` marks the last line of a process.
- `report::reports()`: the process's own, with `start` for a desk that starts, `connect` for its core
  and `flush` for the end. `report::terminal` is for what must be on stderr, or not in the log.

## Test

```bash
cargo test -p desk-boot
```
