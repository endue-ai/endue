# @endue-ai/app-sdk

What an app imports. Layer: Apps (`docs/architecture.md`). Guide: `docs/apps/authoring.md`.

## Public API
- `defineUiApp({ mount(ctx) })`: connect to the runtime, then mount. `ctx` has `appId`, `instance` (its window, ADR 0212), `bridge`
  (`call`, `onEvent`), `state` (`get`, `set`; kept across reloads), `surface`, `commands`, `theme`,
  `settings`, `log`, `events`, `perm`, `data`, `views`, `universal` and `dnd`, typed from `@endue-ai/bridge`.
- `ctx.universal` (ADR 0087): `parse(text)`, `load(source)` (`data`, `asset`, `url`, `file`, `command`, `items`),
  `open(host, view, { setup?, onError?, onData?, onFacets? })` draws `<desk-universal-view>`, runs actions (`fillArgs`),
  keeps `seen` marks (ADR 0542), asks facets for entries in view (ADR 0544): `{ element, data, facets, showFacets, ... }`.
- `ctx.dnd` (ADR 0119): `startDrag({ items, effectAllowed?, image? })` resolves `{ effect, to? }`; `onDrop(target,
  handler, { accept?, at?, effect?, effects? })`, `acceptTypes(target, types)`; `draggable(list, { item })` drags
  past `DRAG_THRESHOLD` px, so a press stays a click. Items: `desk/paths`, `desk/text`, `desk/uri`, `desk/json`.
- `ctx.data` (`data.*`, ADR 0032): `query(query, { scope? })` (`readScope`), `get(source, id)`, `subscribe(query,
  listener)` (unsubscribes). `ctx.views` (`view.*`, `view:manage`): `list()`, `get(id)`, `save(view)`, `remove(id)`.
- `ctx.surface`: `open(id, { placement?, title? })` a handle for `close(handle)` (`ui:surface`); `close()` ends this
  frame's, `show()`/`hide()` a `hidden` one; `onUnload(provider)`: JSON (64 KiB) back as `restored`. Chords reach the desk.
  Openers: `keepFiles(ctx.surface, { files, shown })` fits files, places and edits in it (`textChange`; ADR 0176); `offerStart(empty, ctx, keys)` fills an empty window with its recent files (ADR 0809).
- `ctx.settings` (own keys, `settings.*`): `get(key)`, `set(key, value)`, `list()`, `onChange(listener)`. `ctx.log`:
  `write(level, message, fields?)`, `tail({ channel?, count? })` (`log:read`). `ctx.events.subscribe(names, listener)`
  resolves its unsubscribe (`events:subscribe`). `ctx.perm`: `request(permission, reason, duration?)`, `query(permission?)`.
- `ctx.commands` (`cmd.*`, ADR 0017): `run(id, args)` (`cmd.invoke`, `cmd:invoke`), `list()`, `tools(query?)` (ADR 0088);
  `on(name, handler)` answers its commands and the desk's requests after `mount` (`untilRead(ctx.commands)`: after the app read what it keeps), the handler taking `(args, { caller })`
  (ADR 0367) and returning a result or `answerWith(result, { focus: focusOn(elements, kind), gist })` (ADR 0760).
  Failures: `CommandFailed` (`unknown_command`, `failed`, `cancelled`). `ctx.search.replace(documents)`: 500 / 4 MiB, `[]` clears.
- `ctx.theme`: `get()`, `on(listener)`. `ctx.messages` (ADR 0250): the manifest's `messages` catalogs in the desk's
  language: `t(id, params?)`, `language()`, `onChange`, `ready`. `readBytes(ctx, file, options?)`: 2 MiB `Range`s of
  `fs.url`; `byteSource(ctx, file)`, `startWorker(url)`, `fileHistory`, `restoreFile`.
- `connect(transport?)`, `windowTransport()`, protocol and bridge types, `BridgeCallError`; one tick's calls, one message;
  `desk:ready`/`desk:failed` (ADR 0061); `desk:ping` answered at import (#39); `/_desk/app-sdk.js`.
- `@endue-ai/app-sdk/testing`: `createTestHost({ appId, instance?, state?, restored?, handlers?, commands?,
  settings?, grants?, callers?, prompt?, now?, refuse?, files?, db?, language?, messages? })` runs an app on the stub
  core: `transport`, `calls`, `batches`, `state`, `closed`, `visible`, `ran`, `keys`, `settings`, `grants`, `logged`,
  `surfaces`, `call`, `emit`, `command`, `surfaceState`, `invoke`, `theme`, `language`, `upsert`, `remove`, `settle`; `dnd`
  plays the broker (`drags`, `accepts`, `hover`, `drop`, `move`, `release`, `end`, `cancel`). Byte checks
  (ADR 0071): `assertRoundTrip(bytes, parse, serialize)`, `assertMinimalEdit(before, after, edit)`.

## Testing
`endue app test` runs the SDK host. Themes import `compileTheme`, `gate` and `enduePalette` from `@endue-ai/app-sdk/testing/theme`.
