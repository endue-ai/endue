# desk-app-host

Wasmtime host for logic apps (`desk:host`) and Wasm connectors (`desk:connector`, `specs/wit`), and
later the supervisor for MCP tool apps (MCP runs inside desk-vm). Layer: Rust core
(`docs/architecture.md`). Decisions: ADR 0019, ADR 0034.

## Public API

- `LogicHost::new(host, limits)`: `install(dir)` (kind `logic`), `start`, `deliver_command`,
  `deliver_event`, `reload`, `remove`, `installed`.
- `ConnectorHost::new(host, sink, clock, limits)`: `install` (kind `connector`, `binding: wasm`),
  `reload`, `remove`, `installed`; `create_instance(id, instance, settings)` (checked against
  `instanceSettings`, secrets never kept), `remove_instance`, `instances`, `status`, `pause`, `resume`;
  `tick` (every due sync: the interval, rounds while not `done`, backoff 30 s doubling to 1 h),
  `sync_now`, `query`, `act` (declared actions only), `watch_status`. `PeriodicThread`: the core's
  connector scheduler, a task every period until dropped or the task answers false.
- `IndexSink`: `upsert`, `remove`, `clear`, with the WIT's `Error`; every item is stamped with
  its `source` and checked by specs/item/v0. `Clock` (`SystemClock`, `rfc3339`): when syncs are due.
- `Host`: the desk side of every import, one method per bridge method, called with the app's id.
- `Imports`: one app's imports, refused (`permission-denied`) for what the manifest does not
  declare and for store keys under `desk.`, which hold a connector's instances and cursors. JSON
  crosses the WIT as text (`invalid-params` when it is not JSON).
- `Limits { memory_bytes, time }`: 64 MiB and 1 s per call by default, in epoch `TICK`s of 10 ms.
- `usage(id)`, `usages()` on both hosts: `Usage { memory_bytes, cpu_time, calls, imports }`, the
  store's linear memory now and, from install on, guest time less imports, export calls, imports.
- `AppError`: `Manifest`, `Compile`, `Link`, `TimeLimit`, `MemoryLimit`, `Trap`, `Guest`, `Crashed`,
  `NotInstalled`, `NoInstance`, `Paused`, `Host` (the host refused), `Setup`; and the WIT types.
- `harness` (`desk app test`): `run(dir, &case)` runs one `Case` (a `tests/<name>.test.json`:
  `steps`, scripted `answers`, `expect`ed calls and items) on a fresh host whose desk is a script;
  `run_folder(dir)` runs every test, by name. Both fail with a `HarnessError`. Every import, as
  `{ method, params }`, gets its first matching answer, or the empty one (`docs/apps/authoring.md`).

Each logic app and each connector has its own store, so a trap or a limit stops it alone (every
instance of a connector goes to `error` until a reload). Guests get WASI 0.2 with nothing behind it.

## Testing

`cargo test -p desk-app-host` runs `examples/app-hello-wasm` and `examples/app-hello-connector`
(their committed components) and component WAT (`tests/common`) against a mock `Host`, a recording
sink, a fake clock; `tests/harness.rs` runs the examples on the harness.
