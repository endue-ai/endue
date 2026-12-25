# Writing an endue app

English · [日本語](../i18n/ja/apps/authoring.md) · [中文](../i18n/zh/apps/authoring.md) ·
[Français](../i18n/fr/apps/authoring.md) · [Deutsch](../i18n/de/apps/authoring.md) ·
[한국어](../i18n/ko/apps/authoring.md)

An endue app is a folder. Built-in features use exactly the same format, so anything endue itself does
on screen, your app can do too. This page starts with the kinds of app and their templates, then
covers UI apps in depth, then native apps and, last, themes; tool (MCP) apps come later.

## Updating a community app

Keep the manifest ID so existing settings, grants and saved items still belong to the same app.
Name the manifest `app.json` and validate it with `endue app validate <folder>`.
Update UI imports to `@endue-ai/app-sdk` and the import map to `/_desk/app-sdk.js`.
Check bridge calls and permission declarations against `specs/bridge`.
Rebuild Wasm components against the worlds in `specs/wit`, then run `endue app test <folder>` and publish a new version.
The desktop converts its own saved records on first launch.
If the app keeps user data directly in `localStorage` or IndexedDB, provide an export in the previous
version and an import in the new one. Each surface now loads under a new browser origin.

## Start from a template

`create-app` writes a folder of one kind that passes `endue app validate` and carries one test
(`pnpm create @endue-ai/app` once the package is published):

```bash
pnpm --filter @endue-ai/create-app build
node packages/create-app/dist/create-app.js ../my-app --kind ui
cargo run -p desk-cli -- app validate ../my-app
cargo run -p desk-cli -- app test ../my-app
```

| Kind | What it is | Example |
| --- | --- | --- |
| `ui` | A page in a sandboxed frame, on the SDK (the rest of this page) | `examples/app-hello-ui` |
| `logic` | A Wasm component of the `desk:host` world, in Rust (ADR 0019) | `examples/app-hello-wasm` |
| `connector` | A Wasm component of the `desk:connector` world that brings items in (ADR 0034) | `examples/app-hello-connector` |
| `view` | A view as data: what to show, from which sources; no code (ADR 0032) | `examples/app-hello-view` |
| `policy` | Commands, keys and the other contributions as data; no code (ADR 0017) | the `desk.*` policies in `apps/` |
| `theme` | The design system's values, with the fonts and images they name; no code (Making a theme, ADR 0056) | `examples/app-hello-theme` |

The Rust kinds build with the language's own command: `cargo build --release` in the folder, for the
`wasm32-wasip2` target (`rustup target add wasm32-wasip2` once). The component lands where
`app.json`'s `entry` points.

To see an app on the desk while you work on it, run endue with your folder as a dev app:

```bash
DESK_DEV_APPS=$PWD/../my-app just dev
```

Save any file in the folder and only your app reloads, within a second. The rest of the desk, and
your app's state, stay where they were. A folder that is empty or broken when endue starts appears
as soon as its files arrive or are fixed, without a restart.

### Testing with `endue app test`

`endue app test <folder>` checks the folder as `validate` does, then runs its `tests/` on the host
that matches its kind:

- `ui`, `view`, `policy`, `theme` and the other kinds without Wasm: `tests/*.test.js` or `*.test.ts`
  with vitest on the SDK's test host (`@endue-ai/app-sdk/testing`, see Testing below), in a jsdom
  page. Import the SDK by name, and keep the code you test free of its import, as the templates do
  (`ui/app.js`, with `ui/main.js` calling `defineUiApp(app)`).
- `logic` and Wasm `connector`: each `tests/<name>.test.json` on a scripted desk, the `desk-app-host`
  harness, with the built component:

```json
{
  "steps": ["start", { "command": { "id": "example.my-logic.greet", "args": { "name": "Ada" } } }],
  "answers": [{ "method": "settings.get", "params": { "key": "greeting" }, "result": "Hi" }],
  "expect": {
    "calls": [
      { "method": "cmd.register", "params": { "id": "example.my-logic.greet" } },
      { "method": "cmd.answer", "params": { "result": "Hi, Ada!" } }
    ]
  }
}
```

`steps` are what the desk does: `start`, `command` (`id`, `args`) and `event` (`name`, `data`) for a
logic app, `connect` (`instance`, `settings`) and `sync` (`instance`) for a connector. Each import
the app makes is recorded as a bridge call, `{ method, params }` (`fs.read { path }`,
`cmd.answer { invocationId, result }`), and answered by the first of `answers` with that `method` whose
`params` the call contains: with `result`, or with `error` (`{ "code": "not_found", "message": "…" }`).
A call nothing answers gets the empty answer: nothing, `null`, `[]` or a fresh id; `store.get` returns
what the app set; files and the network answer `not_found` and `unsupported`. The calls in
`expect.calls` must have been made in that order, and a connector's `expect.items` must be among the
items its syncs brought, each matching when it contains what is written. A failure names what was
expected and lists what came instead.

## The folder

| Path | Required | Purpose |
| --- | --- | --- |
| `app.json` | yes | The manifest: id, version, kind, entry, permissions, surfaces |
| `ui/index.html` | yes (the `entry`) | The page endue loads into a sandboxed frame |
| `ui/*.js`, `ui/*.css` | no | Your code and styles, loaded relative to the entry |
| `README.md` | recommended | What the app does and which permissions it asks for, and why |

The manifest follows `specs/app/v0/app.schema.json`:

```json
{
  "id": "example.my-app",
  "version": "0.1.0",
  "kind": "ui",
  "entry": "ui/index.html",
  "permissions": [{ "permission": "fs:read", "paths": ["~/Documents/**"] }],
  "surfaces": [{ "id": "main", "title": "My app", "placement": "center" }]
}
```

Ids are lowercase and reverse-domain (`example.my-app`). The entry stays inside the folder.

## The SDK

Import the SDK through an import map in your entry page; endue serves it at `/_desk/app-sdk.js`:

```html
<script type="importmap">
  { "imports": { "@endue-ai/app-sdk": "/_desk/app-sdk.js" } }
</script>
<script type="module" src="./main.js"></script>
```

```js
import { defineUiApp } from "@endue-ai/app-sdk";

defineUiApp({
  async mount({ appId, bridge, state }) {
    const saved = state.get() ?? { count: 0 };   // survives reloads of this surface
    state.set({ count: saved.count + 1 });
    const { grants } = await bridge.call("perm.query", {});
    bridge.onEvent((event) => console.log(event.event));
  },
});
```

`bridge.call(method, params)` reaches the core. Calls made in the same tick travel together in one
message. A refused call rejects with a `BridgeCallError` whose `code` is, for example,
`permission_denied`.

A surface nobody has seen for a while (behind other windows, off the screen) may be unloaded to save
memory, and it loads again when it shows (ADR 0070). To come back as it was, register what to keep:
`surface.onUnload(() => ({ open, caret, scroll }))` answers the desk's `ui.surface.state` with JSON up
to 64 KiB, and the reloaded page finds it in `surface.restored`. Without a provider it comes back cold;
`state` above still comes back.

The SDK answers the desk's pings (`desk:ping`) by itself from the moment it loads, so awaiting a slow
call never looks like a hang; a frame that stops answering for 5 seconds gets "Not responding" with
Wait and Stop on its window, and Reload brings it back with its last `state` (#39).

### Your surface's origin

Each surface loads on an origin of its own, so an engine that isolates sites can give each window its
own process: `desk-app-surface://<surface>.<label>/<id>/<path>` on macOS and Linux and
`http://desk-app-surface.<surface>.<label>.localhost/<id>/<path>` on Windows. `<surface>` is the surface's
`id` (`main` when you declare none); `<label>` is your app id with every `-` doubled and then every
`.` written as one `-`, so `example.my-app` is `example-my--app`. The path keeps `/<id>/`, so
relative URLs, `import.meta.url`, the import map's `/_desk/` paths and `fs.url` URLs resolve as before.
On your origin a path under another app's id answers 403, except a library's (ADR 0049) and those of the
apps your manifest names in `imports` (`"imports": ["endue.eris"]`), whose code then runs as yours. Build
URLs from relative paths, never from the origin.

### Words in the desk's language

The desk speaks English, Korean, Japanese, Simplified Chinese, French and German, and the
`desk.language` setting chooses which (`system`, the default, follows the computer's language). Ship
your words as message catalogs (ADR 0250, [how](../i18n/apps.md)): one JSON file per language in a folder your manifest names, `"messages": "messages"`, with `en.json` required.
A catalog maps a message id (`greeting.hello`) to a text, or to plural forms the `count` parameter
picks (`{ "one": "{count} file", "other": "{count} files" }`). `{name}` is filled by the parameter of
that name. In the page, `ctx.messages.t("greeting.hello", { name })` reads the desk's language, then
English, then the id. `ctx.messages.language()` names the language, and `ctx.messages.onChange`
hears each change, so you can draw your words again. `defineUiApp` mounts once your catalogs are
in. The format is `specs/app/v0/messages.schema.json`.

## How an app's window opens

A surface with `center` or `floating` placement opens in a window on the desk canvas or in its own
OS window (ADR 0205). The same page and API calls work in both places. Use the surface's `window`
block to set how it opens (ADR 0226).

```json
"surfaces": [{
  "id": "main", "title": "My app", "placement": "center",
  "window": {
    "size": { "width": 480, "height": 360 },
    "minSize": { "width": 320, "height": 240 },
    "resizable": true,
    "opens": "canvas"
  }
}]
```

| Hint | Meaning |
| --- | --- |
| `size` | Your page the first time its window opens, in CSS pixels; on the canvas the desk's title bar and border come on top. 960 × 640 without it, less in a small app window. Later the window opens where the person left it |
| `minSize` | The smallest the person can make your page, at least 240 × 160 |
| `resizable` | `false`: the window has no edge to drag and keeps the size it opened with |
| `opens` | `canvas` (the default): on the desk. `out`: in an OS window of its own, the first time the window shows in a session |

These are hints. A place that a profile or a session saved, and the person's own arranging (a fill, a
snap, tile), size a window on the canvas whatever they say, and a window split into panes follows its
panes. The person moves any window out and back (the palette's "Pop out window", Window > Move to endue (Move to Desk in v0.3.0)). `DESK_APP_WINDOWS` overrides the manifests for one run: `off` keeps every window on the canvas,
`on` opens every app out, and a list of app ids opens those out. `examples/app-hello-window`
runs both ways with one command each.

A move out or back loads your page again, as a wake does: `state` comes back, and so does what
`surface.onUnload` kept. Out of the canvas, three things differ:

* A drag (`ctx.dnd`) does not cross the OS window's edge. Drags inside your page and files from the
  operating system land as on the canvas; a drag let go outside the window ends with the effect
  `none`, and a drag that starts on the canvas never reaches an OS window.
* What the desk asks the person shows in the desk's window, not in yours. `desk.palette.pick` brings
  the desk forward and its answer comes back to your page; permission requests wait in endue.
* A web view (`web.*`) shows in the desk only: it ends when its window moves out.

`desk.files.*` and `desk.buffers.*` work as on the canvas: a file opened in your opener, or a buffer
shown, goes to the OS window where it is and puts it in use.

Any windowed app can open another window by running `desk.apps.open` with
`{ app: ctx.appId, another: true }` under its `cmd:invoke` grant for that command.
To open several, pass `{ app: ctx.appId, count: 10 }`. The answer lists the new IDs in `windows`.
Each is a page of its own, as a file opener's windows are (see `per-file` under Contributions): it
calls as your app, keeps its own `state`, reads its name in `ctx.instance` and closes on its own.
After a restart the desk reopens those that were open, at their places and under the same names.
They share your app's store: keep what one window shows under a key of its own.

## Permissions

Your frame runs sandboxed with scripts only: no access to the desk's page, no top-level navigation, no
forms or popups, and no network connections of its own. Every capability goes through the bridge, and
every bridge call except `perm.*` carries the permission scope it needs (`params.scope`). The core
answers only when the person has granted a permission that covers that scope.

1. Declare everything you may ask for in `app.json` `permissions`.
2. Ask at the moment you need it: `bridge.call("perm.request", { permission, reason })`.
3. Pass the matching scope with each call, as narrow as you can.

The vocabulary (`fs:read`, `fs:write`, `proc:spawn`, `net:fetch`, `audio:capture`, `ui:surface`,
`ui:notify`, `app:manage`, `brain:converse`, `cmd:invoke`, `cmd:advise`, `settings:read`, `log:read`,
`events:subscribe`, `perm:manage`, `data:read`, `connector:manage`, `view:manage`) is in
`specs/app/v0/README.md`.

## Your own process and origin

Today every app frame shares the desk's one page and its one process. endue is moving to Chromium,
where each surface runs in a process of its own (ADR 0140). Nothing changes for your code: the
manifest, the import map, `@endue-ai/app-sdk`, the bridge and the CSP stay as this page describes.

* Each surface gets an origin of its own on the `desk-app-surface` scheme, one per surface rather than per
  app. Load your files with relative URLs, never a hard-coded host, and keep what must last in
  `state` or `store.*`, not in `localStorage` or IndexedDB, which two windows of one app do not
  share.
* A loop, a leak or a crash in your app costs its own window only. A window that has been out of
  sight may sleep and come back with what `surface.onUnload` kept (ADR 0142).
* WebGPU (`navigator.gpu`) becomes available on every OS once the engine is Chromium. Today WebKitGTK
  on Linux has none and macOS needs version 26, so check for it and fall back.
* Workers, WebAssembly and `fetch` with `Range` on `fs.url` URLs work as before (ADR 0048).

## Contributions

An app can add to the desk's default policies without code, in `app.json` `contributes` (ADR
0017): commands the palette lists and keys run, key bindings, display rules, the files it opens, themes,
settings with their defaults, and profiles. Commands, settings and themes start with your app id.

```json
"contributes": {
  "commands": [{ "id": "example.my-app.new", "title": "New note" }],
  "keys": [{ "key": "Mod+Shift+N", "command": "example.my-app.new" }],
  "display": [{ "match": { "app": "example.my-app" }, "area": "right", "size": { "pixels": 360 } }],
  "files": [{ "pattern": "*.md", "app": "example.my-app" }],
  "settings": { "example.my-app.folder": { "kind": "string", "default": "~/notes" } }
}
```

Answer your commands with `ctx.commands.on`, and run any command the desk has with `ctx.commands.run`.
Both go through the core's command registry (`cmd.*`); running a command you do not provide needs a
`cmd:invoke` permission covering its id, such as `{ "permission": "cmd:invoke", "ids": ["desk.theme.*"] }`:

```js
defineUiApp({
  mount(ctx) {
    ctx.commands.on("example.my-app.new", async () => "note-1");      // the answer
    ctx.commands.on("desk.files.visit", ({ buffer, path }) => { /* fs.read it, show it */ });
    ctx.commands.on("desk.files.save", ({ buffer, path }) => { /* fs.write it */ });
    document.querySelector("button").onclick = () => ctx.commands.run("desk.theme.toggle");
  },
});
```

A file opener answers `desk.files.visit`, `desk.files.save` and `desk.files.revert`, and marks unsaved
work with `desk.buffers.update { id, modified: true }`. The theme reaches your frame as `--desk-*` CSS
properties and `ctx.theme`. Key chords pressed in your frame reach the desk's keymap unless you call
`preventDefault()`. The defaults, and what each one decides, are listed in `apps/README.md`.

A command, or a file that opens your app, can arrive before the app has read what it keeps, and a list
saved then replaces the kept one. Register such handlers through `untilRead` of the SDK, and they wait:
`const { commands, read } = untilRead(ctx.commands)`, then `await read(() => loadMyNotes())`.

An opener that shows one file at a time can open each file in a window of its own: give its first
surface `"instances": "per-file"` (ADR 0212). The desk then opens a window for each file the person
opens, each a page of its own on `<surface>--<n>.<label>`, and sends each window only its own file's
`desk.files.visit`, `desk.files.revert` and `desk.buffers.show`. Opening an open file brings its window
forward, and a file your page opens itself (`desk.files.open`) stays in that page's window.
`ctx.instance` names the window: `<app id>@<n>`, or your app id for the first. Every window calls
as your app, with its grants, settings and commands, and keeps its own `state`. The setting
`desk.files.window: shared` keeps one window for every file.

## Commands for agents

An agent of endue AI, or the local brain, works the desk through the same commands people run (ADR
0088). Mark a command `agent` and say what it does, what it takes and what it answers; the core checks
every invocation's args against `args`, lists the command in `cmd.tools`, and offers it in the desk's
brain turns as a tool named after its id (`example_my-app_notes`):

```json
"commands": [
  {
    "id": "example.my-app.notes",
    "title": "Notes: list",
    "description": "The notes in a folder, newest first: name, path and when each changed.",
    "args": { "type": "object", "properties": { "folder": { "type": "string" } }, "additionalProperties": false },
    "result": { "type": "array", "items": { "type": "object" } },
    "agent": true,
    "readOnly": true
  },
  { "id": "example.my-app.publish", "title": "Notes: publish", "description": "Publish a note to the web.", "agent": true, "irreversible": true }
]
```

`readOnly` says the command answers data and changes nothing the person keeps. A command runs with your
app's grants, not the agent's, so mark `irreversible` whatever runs programs, sends, deletes or
publishes: an agent's call then waits for the person's approval with its args shown.
Say what it risks with `risk`: `local` for a change that stays on the desk and your app can take back,
`send`, `destructive` or `runs`. At its default level Eris runs a `local` command without asking, and
one with no `risk` always waits (ADR 0464). Require no arg a
person's bare run from the palette leaves out; check it in the handler instead. A command you register
at run time takes the same fields (`description`, `argsSchema`, `resultSchema`, `agent`, `readOnly`) with
`cmd.register`, and `ctx.commands.tools()` lists the agent commands your grants cover. The built-in
git, terminal, docker, calendar and database apps are examples.

An agent runs a command you mark `agent` without asking the person, since installing your app was
their yes to what it offers (ADR 0268). A command you leave unmarked asks the person before an agent
runs it, and no agent runs any command of an app that declares `perm:manage` (ADR 0367). A handler
gets who invoked it as its second argument, `{ invocationId, caller }`; an agent's caller starts with
`agent:` or `mcp:`, so a command can refuse an agent what only the person may do.

## Editing files: edit tiers

A file opener reads first and edits later (ADR 0045). Once it edits, every format it opens has an edit
tier beside its read tier, one of three (ADR 0071):

| Edit tier | What it promises | On save |
| --- | --- | --- |
| `lossless` | Saving an unchanged file gives the same bytes, and an edit changes only the bytes it must | Overwrites the file |
| `text` | The content survives; the formatting may not (comments, spacing, key order) | The first save of each file asks: "Save as copy" (the default) or "Overwrite" |
| `read-only` | Nothing is saved | Refuses `desk.files.save` |

Say the tier of every format in your README (a table of formats with their read and edit tiers) and on
your surface before the first edit, with the `desk-edit-tier` element of `@endue-ai/ui`. A format you
name no tier for is `read-only`, and so is a file that does not open at its full read tier. Promise
less than you do, never more. The element's `label` and `detail` attributes take your own words.

```html
<desk-edit-tier tier="lossless" format="CSV"></desk-edit-tier>   <!-- CSV · Lossless editing -->
```

`lossless` is a promise about bytes, so prove it with the two checks in `@endue-ai/app-sdk/testing`,
over fixtures that carry your format's corners: a BOM, CRLF and mixed line endings, no final newline,
quoting and escapes.

```ts
import { assertMinimalEdit, assertRoundTrip } from "@endue-ai/app-sdk/testing";

const model = assertRoundTrip(bytes, parse, serialize); // serialize(parse(bytes)) must be bytes
setCell(model, "B2", "Busan");                           // B2 held "Seoul"
assertMinimalEdit(bytes, serialize(model), { find: "Seoul", bytes: "Busan" });
```

`parse` gets a `Uint8Array`; strings are taken as UTF-8. A span is `{ offset, length }` in bytes of the
file, or `{ find }`, the only place those bytes occur; `bytes` says what it must become, and without it
the span may become anything. A failure names the first differing byte with its line and column, the
hex and text around it, and the changes outside the span. The checks import nothing, so a plain Node
test can import `packages/app-sdk/src/testing/round-trip.ts` by path.

## Items and views

What the apps a person connects hold reaches the desk as items of one shape (`specs/item/v0`, ADR
0032): events, tasks, messages, notes and more, from every source alike. `ctx.data` reads the desk's
index under a `data:read` permission and passes the narrowest scope a query needs; `ctx.views` reads
and saves the person's views under `view:manage`:

```js
const { items } = await ctx.data.query({
  kinds: ["task"],
  where: [{ field: "due", op: "lt", value: "2026-10-31T00:00:00+09:00" }],
});
const stop = await ctx.data.subscribe({ kinds: ["task"] }, (changes) => redraw(changes));
await ctx.commands.run("desk.views.open", { id: "desk.today" });
```

A view is data, not code (`specs/view/v0`): the built-in `desk.views` draws it with the
`@endue-ai/ui` elements (`desk-list`, `desk-table`, `desk-agenda`, `desk-stat`, `desk-markdown`,
`desk-card`), and its templates know the clock (`{today}`, `{tomorrow}`). Your page can import the
same elements (`"@endue-ai/ui": "/_desk/ui.js"` in its import map) once the app serves them; the
runtime's test server does today.

### Universal views

A universal view (`specs/view/v0/universal.schema.json`, ADR 0087) shows entries from any source that
serves one YAML format, the universal data format, as a timeline, calendar, kanban, list, text, chat or
agent run. Keep the view as data and open it with `ctx.universal`. Its source can be inline data, a file
in your app's folder (`asset`, no permission), a URL (`net:fetch`), a desk file (`fs:read`), another
app's command or the desk's items, and the view stays the same:

```js
const board = ctx.universal.open(document.getElementById("root"), {
  type: "kanban",
  types: ["kanban", "list", "timeline", "calendar"],
  source: { asset: "data/board.yaml" },
  map: { group: "column", start: "due" },
  move: { command: "example.board.move", args: { id: "{id}", to: "{move.to}" } },
});
```

`<desk-universal-view>` from `@endue-ai/ui` draws it; `ctx.universal.load(source)` and
`ctx.universal.parse(text)` give you the document itself. Without an app of your own,
`desk.universal.open` opens one by command. `examples/app-hello-universal` is the smallest.

A view app (`kind: view`) has no code, and the desk draws its views with the view app's own grants,
not those of the app that draws them (ADR 0948). Declare in `permissions` what its views read and
run: `data:read` of the kinds its sources read, `cmd:invoke` of the commands its actions run,
`fs:read` or `net:fetch` for a file or URL source. `examples/app-hello-view` declares the
`data:read` of notes it lists.

## Drag and drop between apps

Apps drag *desk data* to each other through `ctx.dnd` (ADR 0119). The desk brokers every drag. It
draws the drag image above all frames and offers the drag to the frame under the pointer. It hands
the items only to the frame they land on.

| Type | Item |
| --- | --- |
| `desk/paths` | `{ paths: [{ path, kind? }] }`: absolute bridge paths; `kind` is `file` or `folder` when the source knows |
| `desk/text` | `{ text }` |
| `desk/uri` | `{ uri, title? }` |
| `desk/json` | `{ kind, value }`, offered as the type `desk/json:<kind>`, for example `desk/json:db/rows` |
| `text/plain` | `{ text }`: the fallback the desk adds when a drag offers none |

```js
// A source: a row drags once the pointer has moved past DRAG_THRESHOLD, so a click stays a click.
ctx.dnd.draggable(list, {
  item: (target) => {
    const row = target.closest("li");
    return row && { items: [{ type: "desk/paths", paths: [{ path: row.dataset.path, kind: "file" }] }] };
  },
});

// A target: it names the types it takes, gets only those, and answers the effect it performed.
ctx.dnd.onDrop(document, async (drop) => {
  for (const { path } of drop.paths ?? []) await open(path);
  return "link";
}, { accept: ["desk/paths", "text/plain"] });
```

* `startDrag({ items, effectAllowed, image })` starts a drag from your own pointer handling and
  resolves with `{ effect, to }` once it ends.
* While a drag hovers your target, the element it would land on carries
  `data-desk-drop="copy|move|link"` for your CSS.
* `options.at(element)` picks that element, and `options.effect(over)` the effect. By default Alt
  copies, Mod moves and both link.
* A frame that accepts none of a drag's types never hears of it.
* Files dragged from the operating system arrive as `desk/paths` from `os`, with copy and link
  allowed.

A drop hands over paths and data, not access. Read a dropped path with `fs.read` under your own
grants, and ask with `perm.request` when they do not cover it.

To test, use `host.dnd` from `createTestHost`:

* `host.dnd.drop({ items, over })` offers items to your targets as the desk does, and resolves with
  the effect.
* `host.dnd.release()` drops your own drag back on you.
* `host.dnd.drags` lists the drags you started.

## Testing

`@endue-ai/app-sdk/testing` runs your app without a browser, against a mock bridge:

```ts
import { defineUiApp } from "@endue-ai/app-sdk";
import { createTestHost } from "@endue-ai/app-sdk/testing";

const host = createTestHost({ appId: "example.my-app", handlers: { "perm.query": () => ({ grants: [] }) } });
await defineUiApp(myApp, host.transport);
await host.settle();
// host.calls, host.state, host.emit(event), host.upsert(item)
```

Before you publish, `endue app validate <folder>` must pass; CI runs it for every folder in
`apps/` and `examples/`.

## Native apps

A native app (kind `native`) is a program of your own, in any language, that endue starts as a
process of its own (ADR 0154). It draws its window on the GPU with the API you choose, into a texture
it shares with the desk, and calls the same bridge a UI app calls. The desk's compositor draws
its window like any other (ADR 0156); `just example app-native-wgpu` builds the example and runs it
in a desk.

```json
{
  "id": "example.my-native",
  "version": "0.1.0",
  "kind": "native",
  "native": {
    "binaries": {
      "macos-aarch64": "bin/macos-aarch64/my-native",
      "linux-x86_64": "bin/linux-x86_64/my-native"
    },
    "args": [],
    "graceMs": 2000
  },
  "permissions": [{ "permission": "ui:notify" }],
  "surfaces": [{ "id": "main", "title": "My native app", "placement": "center" }]
}
```

* `native.binaries` names the program for each `<os>-<arch>` as Rust names them (`macos-aarch64`,
  `linux-x86_64`, `windows-x86_64`, ...), inside the folder. A desk without a program for its own
  platform does not load the app, and its app list says why. There is no `entry`.
* **Start.** The desk runs the program in the app's folder when its window opens or wakes. Its
  environment names two connections the desk made for it: `DESK_SURFACE_FD`, where it speaks the
  surface protocol (`specs/surface/v0`), and `DESK_BRIDGE_FD`, the bridge on the wire of `desk.sock`;
  on macOS also `DESK_SURFACE_MACH_SERVICE`, where its IOSurfaces' Mach rights go.
* **Frames.** The desk sends `create` with the size in logical pixels and the display's scale. The
  app says `desk:hello`, draws into an IOSurface (macOS) and `attach`es each frame with what
  changed, and draws again once the desk sent that frame's `release`. `resize`, `show` and `hide`,
  `pace`, the pointer and the keys arrive in the window's own coordinates.
* **Focus.** Tab moves through an app as through a web page. When Tab or Shift+Tab reaches its
  window, the desk sends `focus.enter` with `edge: first` or `last`. When Tab leaves the app's
  first or last part, the app sends `focus.leave` with that edge, and the keys go back to the desk.
  In Rust, `native::focus::FocusOrder` keeps the parts in Tab order and `App::leave_focus` sends it.
* **The bridge.** Every call is checked against the manifest's permissions and the person's grants,
  as for any app. The desk knows the app by the connection it gave it, never by what it says.
* **Hangs, deaths and sleep.** Answer each `desk:ping` with a `desk:pong` from the loop that draws: an
  app silent for 5 seconds shows Not responding, with Wait and Stop. A process that ends while
  its window is live died: the window says so and loads again once. `sleep` (the window left the
  live budget) asks it to keep its state (`desk:state`, or an answer to `ui.surface.state`) and exit;
  `wake` starts it again and its `desk:init` hands the state back. The desk kills a process that has
  not exited `graceMs` after it was asked.
* **No sandbox.** A native app runs as the person, with their files and network; only its bridge
  calls are checked. Install only native apps you trust.

In Rust, `desk-surface` with its `native-wgpu` feature does the wire for you:
`native::app::App` connects, hears the desk (and answers its pings) and sends frames,
`native::bridge::Bridge::call` calls the bridge, and `native::iosurface::SharedTexture` is an IOSurface
as a wgpu texture. `examples/app-native-wgpu` is a whole app: a wgpu scene, one bridge call
(`settings.get` of its own setting) and its state kept across sleeps. Frames from a native app
reach the desk on macOS today; Linux (DMA-BUF) and Windows (D3D11 shared handles) follow (#61).

## Making a theme

A theme is an app of kind `theme`: the design system's values and the font and image files they name,
no code, so it asks for no permission (ADR 0056, ADR 0057). Start from the template or the example:

```bash
pnpm --filter @endue-ai/create-app build                       # once
node packages/create-app/dist/create-app.js ../my-theme --kind theme
DESK_DEV_APPS=$PWD/../my-theme just dev
cargo run -p desk-cli -- theme apply local.my-theme
```

Once the package is published this is `pnpm create @endue-ai/app my-theme --kind theme`. The template
has every role colour for both schemes, every other layer at its default, and a README that says what
each one paints; `examples/app-hello-theme` is the smallest theme with a font and a backdrop.
Installing a theme does not apply it: the setting `desk.theme.active` names the one in force, chosen in
the theme studio (the palette button at the top right, or Themes in the command palette), with
`desk.theme.use` or with `endue theme apply`.

The studio makes themes too: "Tune a copy" (or `desk.theme.edit`) opens its editor on a copy of the
selected theme, "New theme" on the endue theme. Every layer has its controls, fonts, backdrop images
and paper included (a page in the paper with its text on it, and "Use Ink's paper" to take the layer
out); the whole desk shows the draft as it changes, the gate's fixes are listed under the palette, and
Save keeps it as your own theme (`local.<name>`). A folder is how a theme lives in a repository, is
tested, and is published.

### The block

`app.json` has kind `theme` and a `theme` block (`specs/app/v0/theme.schema.json`), and no
`entry`, `permissions`, `surfaces`, `contributes` or `autoload`:

```json
{
  "id": "example.dusk",
  "name": "Dusk",
  "version": "0.1.0",
  "kind": "theme",
  "theme": {
    "license": "Apache-2.0 AND OFL-1.1",
    "type": {
      "sans": "\"Space Grotesk\", system-ui, sans-serif",
      "fonts": [{ "family": "Space Grotesk", "src": "fonts/space-grotesk.woff2", "weight": "300 700" }]
    },
    "shape": { "radius": "round" },
    "dark": {
      "colors": { "background": "#1a1412", "text": "#f6ede6", "primary": "#ff9a62", "primaryForeground": "#2a1206" },
      "backdrop": { "gradient": ["#2e1c15", "#1a1412"], "glow": "rgba(255, 140, 80, 0.12)" }
    }
  }
}
```

`author`, `license` (an SPDX expression for the theme and its files), `tags`, `preview` (up to five
colours for its gallery card) and `origin` (the sentence and the theme it started from) describe it.
`light` and `dark` hold one scheme each. A theme needs one of them; the desk's own theme stands in for
the other.

### Layers and presets

Seven layers, each with a default, so a palette alone is a theme:

| Layer | Key | Values |
| --- | --- | --- |
| Palette | `<scheme>.colors` | Token name (camelCase) to a CSS colour: the roles in `docs/design-system.md`, the shell's and Eris's tokens. A role left out keeps the desk's |
| Material | `<scheme>.material` | `opacity` 0.6–1, `blur` 0–24 px, `noise` 0–0.15, `border` 0–2 px, `shadow` none, soft or strong |
| Type | `type` | `sans` and `mono` font stacks, `scale` 0.85–1.25, `tracking` −0.02–0.05 em, `fonts` |
| Shape | `shape` | `radius` none, subtle, soft or round; `density` compact, comfortable or spacious |
| Motion | `motion` | `personality` snappy, smooth or calm |
| Backdrop | `<scheme>.backdrop` | A `color`, a `gradient` of two to four colours at an `angle`, or an `image` with `fit` cover or tile; a `glow` |
| Paper | `<scheme>.paper` | The page a person's document sits on (documents, slides, sheets, the reader): `surface`, `text`, `textMuted` and `border`. Left out, Ink's paper in both schemes |

`<scheme>.terminal.ansi` gives the terminal its sixteen colours and `<scheme>.contrast` the palette's
changes under high contrast. Radius, density, motion, type scale and shadow are presets: the runtime
turns each name into tokens (`docs/design-system.md`, "Choosing a theme"), so a theme keeps working when
the desk retunes them. Numbers are bounded and values carry no `url()`, so any valid theme stays usable.

### The gate

The desk gates every theme it applies (`@endue-ai/ui/theme`): text reaches 4.5:1 on its ground, borders
and fills 3:1, and under high contrast 7:1 and 4.5:1. A foreground that falls short moves only its OKLCH
lightness, as little as reaches the ratio; a ground never changes. Without a `contrast` palette a theme's
high contrast is derived the same way from its own colours. Check your pairs in both schemes, so the
gate has nothing to fix.

Two roles came later and every theme answers them. The attention status (`statusAttention`,
`statusAttentionSoft`, `statusAttentionText`) marks work that waits on the person: a status of its own,
never a failure, so give it a hue apart from `danger`'s; its text reaches 4.5:1 on the card, the page and
its soft surface. Paper is Ink's unless the theme means a paper of its own: then set `paper` in each
scheme, usually the same in both so a document stays paper when the desk turns dark, with `text` and
`textMuted` at 4.5:1 on `surface`. The built-in Paper & Ink and Amber CRT set their own; the others keep
Ink's.

### Assets and limits

Fonts are `.woff2` files and images `.png`, `.jpg` or `.webp` (no SVG, which can carry script), inside
the folder: 2 MiB each and 8 MiB together. Name a font's licence in `license` and keep its licence file
beside it; the built-in themes keep `fonts/OFL.txt` and a `fonts/SOURCE.md` with the upstream and the
checksums. The desk loads a theme's fonts as `FontFace` in the shell and in every app frame; only the
shell draws the backdrop.

### Testing a theme

```bash
cargo run -p desk-cli -- app validate ../my-theme
cargo run -p desk-cli -- app test ../my-theme
```

`endue app validate` checks the block against the schema and the files against their limits.
`endue app test` runs the template's `tests/theme.test.ts` with vitest on the SDK's test host: it
compiles both schemes with `compileTheme` and gates them over the endue palette with `gate`, as the
desk does before it applies a theme, and fails with every fix the gate would make.

### Sharing as `.desk-theme`

```bash
cargo run -p desk-cli -- theme export local.my-theme     # local.my-theme.desk-theme in Downloads
cargo run -p desk-cli -- theme import ~/Downloads/dusk.desk-theme
```

A `.desk-theme` is one JSON file: `format` `desk-theme/1`, the theme's `app.json` as `manifest`, and
the files its block names in `files`, base64, 16 MiB at most (ADR 0058). Importing one checks it as a
theme app and installs it in the person's themes folder, where an id outside `local.` and `market.`
becomes `local.<its name>`; `endue theme list` shows it and `endue theme remove` deletes it. The studio's
Export and Import do the same, and it takes a `.desk-theme` dropped on it.

### The market

The studio's Market tab lists the themes of the markets that the setting `desk.theme.markets` names, by
the https URL of each index (ADR 0060). The default is this repository's `market/themes/index.json` on
`main`, read from `https://raw.githubusercontent.com/endue-ai/endue/main/market/themes/index.json`. Add
another market's index after it in `init.yaml`; when two markets list the same id, the first one wins:

```yaml
settings:
  desk.theme.markets:
    - https://raw.githubusercontent.com/endue-ai/endue/main/market/themes/index.json
    - https://themes.example.com/index.json
```

Each card shows a theme's preview colours, name, author and licence, and where it stands on this desk:
Available, Installed, Update available or Edited. Preview downloads the `.desk-theme`, checks its
sha256 and shows it on the whole desk without installing it. Install brings it in through
`theme.import` with its URL and sha256, under its id inside `market.`, and Apply puts it in force. An
update replaces a market theme only while you have not changed it; a theme you changed stays yours.

To offer a theme to this market, open an issue with its bundle attached (step 1). The team adds it and its index
entry to `market/themes/` (steps 2 and 3):

1. Export the theme (`endue theme export <id> <file>`, or Export in the studio) with an id inside
   `market.`, a version, `theme.author` and `theme.license`: an SPDX expression that covers its fonts
   and images too.
2. Put the file in `market/themes/` as `<name>.desk-theme` and add its entry to `index.json`
   (`specs/app/v0/theme-index.schema.json`): `id`, `name`, `version`, `description`, `author`,
   `license`, `tags`, up to five `preview` colours, `url` (the file name), `sha256` and `size`.
3. Run `node scripts/theme-market.mjs`. The market checker, part of `just check`, refuses a wrong hash
   or size, a missing licence, a duplicate id and a bundle that is not a valid theme app; a test
   gates every market theme in both schemes.

An update is a new version with its new bundle, sha256 and size. `market/themes/README.md` has the
same steps.
