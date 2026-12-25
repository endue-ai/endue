# specs/wit

Two packages, parsed as one folder. `desk-host.wit` is the host interface (`desk:host`) logic apps
import as Wasm components. It is a subset of the endue bridge: every function is one bridge method named
`<interface>.<function>`. `desk-connector.wit` holds the nested package `desk:connector`, the world Wasm
connectors build to (below); it has no top-level `package` line, so the folder stays one main package.

| Interface | Bridge methods |
| --- | --- |
| `fs` | `fs.read`, `fs.list`, `fs.write`, `fs.history`, `fs.restore` |
| `net` | `net.fetch` |
| `ui` | `ui.notify` |
| `perm` | `perm.query`, `perm.request` |
| `store` | `store.get`, `store.set` |
| `cmd` | `cmd.register`, `cmd.unregister`, `cmd.list`, `cmd.invoke`, `cmd.answer` |
| `events` | `events.subscribe`, `events.unsubscribe` |
| `settings` | `settings.get`, `settings.set`, `settings.list` |
| `log` | `log.write`, `log.tail` |

Calls carry no scope; the host attaches the app's grant and anything not granted fails with
`permission-denied`. JSON (store and setting values, command args, schemas and results, log fields, the
permission `perm.request` asks for) crosses as text.

The `app` world exports three functions the host calls: `start` after loading the app and after
every reload; `on-command(invocation-id, command-id, args-json)` for each invocation of one of its own
commands, answered through `cmd.answer`; `on-event(name, data-json)` for the events about its own work
(`cmd.answered`, `settings.changed`, `perm.changed`) and those it subscribed to. They are world functions,
not interfaces, because they are not bridge methods.

Process, audio and watch calls are not available to logic apps in v0. Nor are `ui.surface.open` and
`ui.surface.close`: no `<interface>.<function>` name can hold their inner dot, and a logic app
declares no surfaces to open. `fs.list` entries carry `modified-at` (RFC 3339 in UTC), none when the
desk cannot tell. `fs.history` answers `version` records (id, `at`, caller, size, sha256) newest first,
and `fs.restore` writes one back as `fs.write` does (ADR 0076).

## The connector world

`desk:connector/connector` is what an app of kind `connector` with `binding: wasm` builds to
(`specs/connector/v0`, ADR 0034). It imports `fs`, `net`, `perm`, `store`, `settings` and `log` from
`desk:host` (no `ui`, `cmd` or `events`) and exports four world functions the host calls:

| Export | The host calls it |
| --- | --- |
| `sync(instance, cursor)` | On the manifest's interval and on demand; again at once while `done` is false |
| `query(instance, query)` | For a live query beyond the index; `unsupported` when there is none |
| `act(instance, action, args-json)` | For an action in `resources[].actions`, which the host checks first |
| `status(instance)` | When an instance is created: ok, or the reason it cannot sync |

`desk:connector/types` mirrors `specs/item/v0` without `source`: the host stamps `{ connector,
instance }` on every item, so a connector writes only under its own. Settings, an item's kind fields
(`details`) and `raw`, query conditions and sort, and action args and results cross as JSON text, which
the host checks (`invalid-params`). An instance's settings arrive in `instance.settings`; `settings`
reads and writes the connector's own app settings, which all its instances share, and `net.fetch`
reaches only the hosts the person granted it (`net:fetch`), as for logic apps. Its `log` lines go to
its own channel. `crates/desk-bridge/tests/wit.rs` parses the folder and checks
that every interface function maps to a bridge method and what each world imports and exports.
