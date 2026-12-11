# desk-core

The Rust kernel for endue handles bridge requests, permissions, apps, storage, history, brain conversations, `init.yaml` and its sync. The [bridge contract](../../specs/bridge/) defines the requests and responses.

## Public API

### Bridge and system access

- `Core::new(Roots { home })` creates the kernel. Call `Core::handle(caller, BridgeRequest) -> BridgeResponse` off the UI thread because requests can wait for a decision. `audio.capture.*` and `audio.wake.*` (ADR 0503) need `with_audio`, words `with_speech`; without them `unsupported`.
- `proc.spawn` checks the command and requires a `pty` grant and scope for a PTY. `proc.output` and `proc.exit` reach the caller only. Later calls check ownership and scope.
- `net.fetch` checks `net:fetch` (`Target::Url`) on the URL and every redirect through `desk-sys`. `net.connect` checks `net:connect` (`Target::Endpoint`) on the host and port and sends bytes to the caller.
- `ui.surface.open` requires `ui:surface` and a declared surface. `ui.surface.*` events go to `desk`. `set_surface_snapshots` attaches the shell's `SurfaceSnapshots` for `ui.surface.snapshot`. An app can snapshot its own surfaces.
- `db.*` opens PostgreSQL sessions through `desk-pg` under `db:connect`. Each caller owns up to 16 sessions (`database_count()`), closed on stop or grant loss (ADR 0281). `with_db_passwords` connects `db.passwords.*` to the OS keychain for login by `passwordRef`. Callers receive a reference and the password stays in the keychain (ADR 0311).
- `ssh` tunnels sessions through `desk-ssh`. Every hop needs `db:connect`. `with_db_ssh_hosts` records the caller's first trusted keys in `db-ssh-hosts.json`. A changed key requires `db.hostKeys.delete` before reconnection (ADR 0359).
- `set_web_views` attaches the shell's `WebViews` for caller-scoped `web.*` under `web:browse`, with `web_allows` and `web_changed` callbacks (ADR 0216). `web.read` and `web.act` need `web:control` at the last address the shell reported (`core_web_control.rs`, ADR 0272). `set_dialogs` attaches `Dialogs` for `dialog.*` and grants the selected item.
- `fs.read` accepts ranges. `fs.url` creates tokens for `file_url(token)` (ADR 0041). `with_history_dir(dir)` saves the contents replaced by `fs.write` (ADR 0076). `cmd.undo` and `cmd.redo` share a stack for file changes and successful commands that name an `undo` (ADR 0077). `with_opener` opens links.
- `Core::grant`, `with_grant_file(path)` and `with_prompter` configure permissions (`RefuseAll` by default, ADR 0029). `perm.request` and `shell.open` prompt holders of `perm:manage`. Agent requests must fit `agents.<id>.allow`, prompt within it, log to `perm` and hold irreversible calls (ADRs 0072 and 0078).

### Events, apps and conversations

- `EventBus` exposes `subscribe`, `subscribe_addressed`, `publish` and `publish_to`. Inspect `subscription_count()`, `watch_count()`, `process_count()`, `surface_count()` and `file_url_count()`. `media_type(name)` resolves a media type.
- `native_launch(id)` and `native::NativeProcess::start` launch native apps with two inherited connections and serve the bridge as the app. Ask the app to `stop`, then `kill` it after `graceMs` if needed. `native::platform()` identifies the platform (ADR 0154).
- `with_app_store(path)` and `with_lock_file(path)` configure storage and `apps.lock` (`lock::{folder_sha256, parse, render, plan}`). Use `validate_dir(dir)`, `install_app(dir, built_in)`, `install_apps_in`, `remove_app(id)`, `apps()`, `app_file(id, path)` and `watch_apps()`. Disabling an app removes its commands, requests, subscriptions, processes, surfaces and URLs and pauses its connectors.
- `with_store_file`, `with_settings_file`, `with_log_dir` and `Core::log` configure persistence and logging. `with_memory_dir` enables `memory.*` and `record_episode`. Turns carry memory, and `desk-remember` requires approval (ADRs 0095 and 0096).
- `with_brain(brain, BrainOptions)` and `with_brains(Brains)` configure conversation backends. `brain.use` selects endue, local, echo or claude, and falls back to local if a remote backend is unreachable (ADR 0094). `route_tools()` calls tools as the agent or Eris and records each hand-off as a `tool` step. `brain.say` presents `desk` first in words. Use `open_session` to open a session (ADRs 0089 and 0109).
- `account::Account`, `with_account` and `start_account` provide the endue ID device grant and a mode-0600 token file. `account.settings.*` uses `desk-platform` (ADR 0130). `with_account_connectors(keychain)` serves `account.connectors.*`: the desk's own key for the account's connectors, kept in the keychain alone and revoked on turn-off and sign-out; `settle_account_connectors` revokes what could not be revoked (ADR 0407). `with_local_agents(LocalAgents::new(LocalAgentsOptions::new(home, data)))` serves local agent sessions, copies and runs under `agents:manage`, including `agents.run` (ADR 0110); `agents.accounts` and `agents.usage` count each account's tokens from the session files, incrementally, once `start_local_agents` lets them send `agents.usage.changed` (ADR 0535); `agents.limits` answers each account's limit windows where its program states them, and `agents.reporter.*` plans, installs and removes the status-line reporter for Claude Code, with `agents.limits.changed` (ADR 0536).

### Startup and integrations

- Startup screens state files and keeps unreadable files as `<name>.broken`. Inspect `keep_broken`, `broken_in`, `broken_files()`, `with_index_file`, `keep_broken_views` and `report_broken`. `with_safe_mode(SafeReason)` and `safe_mode()` limit policies to `desk.*`. `apps.quarantined` lives in the `desk` store. `LastStart` tracks startup (ADR 0061).
- `with_init_file`, `init()`, `init_problem()`, `with_sync`, `sync_init()` and `resolve_init(Keep)` manage `init.yaml`. `MockRemote` stands in for endue during sync. `desk_files(home, data)` checks local files (ADR 0016, #288).
- `with_index(Arc<dyn ItemIndex>)` serves `data.*` under `data:read`. `with_calendar(source)` supplies `desk.calendar` and `desk.reminders`. `with_clock` and `with_secrets_file(path)` configure the integration layer (ADR 0036). `start_connectors()`, `tick_connectors()` and `start_connector_scheduler(period)` run Wasm connectors on `desk-app-host`.
- `with_routines_dir(path)` serves `routines.*` to the desk alone: routines Eris runs on this computer at set times or on events, kept in `routines::Book`. `tick_routines()` (also run by `tick_connectors()`) starts what is due; while the person is away a run holds whatever cannot be taken back for their answer (ADR 0500). A routine can start on an event instead, watched under a read grant of its own, bursts joined into one run (ADR 0501).
- `with_mcp_file(path)` serves `mcp.*` under `connector:manage`, to the person alone: the local MCP servers from `init.yaml` and from `mcp-local.json`, turned on, off and removed live. The supervisor reads `mcp_desired()`, follows `mcp_watch()` and reports with `mcp_report` (ADR 0560).
- `watch_views()` starts a `ViewWatcher`. `view_problems()` reports problems in `~/.desk/views/*.yaml` and app views marked `source: app`.

## Testing

Run `cargo test -p desk-core`. In `tests/`, process tests use the test executable, network tests use in-process listeners, and integration tests use a temporary index, calendar and clock. `conversation`, `agent_tools`, `approval_tools`, `directory` and `lease` start `brain-echo` and need Node. `local_agents` and `local_agent_usage*` read fixtures and `local_agent_runs` uses shell scripts on Unix. `db_live`, the `db-bridge` example and live database app tests use the PostgreSQL server named by `ENDUE_DB_TEST_POSTGRES`. The `db` tests run locally without a server.
