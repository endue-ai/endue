# endue app v0

`app.schema.json` is the `app.json` manifest every app folder carries, built-in and community
apps alike. `permission.schema.json` is the permission vocabulary: app manifests declare these
permissions, and every bridge call carries the one that covers it. `contributes.schema.json` is what an
app adds to the desk's policies as data (ADR 0017). `theme.schema.json` is a theme app's `theme`
block (ADR 0056, ADR 0057), and `theme-index.schema.json` a theme market's index (ADR 0060).
`messages.schema.json` is a message catalog: an app's or the desk's words in one language (ADR 0250).

## Manifest

| Field | Meaning |
| --- | --- |
| `id` | Reverse-domain id with a dot, lowercase: `endue.eris`, `example.hello-ui` |
| `version` | Semantic version |
| `kind` | `ui` (sandboxed iframe), `logic` (Wasm), `tool` (MCP inside the VM), `policy` (data only), `library` (files other apps import), `connector` (items in, actions as commands; Wasm or MCP), `view` (data only), `theme` (a theme's values and files), `native` (a program per OS in a process of its own) |
| `entry` | Entry file relative to the app folder, never outside it; `policy`, `library`, `view` and `theme` apps have none |
| `icon` | The icon that stands for the app in its windows' titles, the launcher and the search: a name of the desk's icon set (`@endue-ai/ui`, `docs/design-system.md`), lowercase words joined by hyphens. With none, or a name the set lacks, the app shows the box |
| `permissions` | Everything the app may ask for; each is granted by the person at first use; a `library` has none. The core asks for, grants and allows nothing they do not cover (ADR 0260): a `*` host or program, or a `/**` path, covers any the person names at run time, and an install grants no declaration holding one |
| `surfaces` | Surfaces a UI or native app can open, with a placement (`hidden` until it shows itself); other kinds declare none. A file opener's first surface with `instances: "per-file"` opens a window of its own for each file (ADR 0212), and every windowed app can open another window through `desk.apps.open` with `another: true` or a positive integer `count` for that many new windows (ADR 0441); `--` in a surface id is reserved for those windows' hosts. The first surface's `window` says how its window opens on the canvas and in an OS window alike (ADR 0226): `size` and `minSize` (the app's page, `width` and `height` in CSS pixels, 240 × 160 to 4096), `resizable`, and `opens` (`canvas` or `out`); hints, which a saved place and the person's arranging override |
| `contributes` | Commands, keys, display rules, file openers, themes, settings, profiles, palette providers and other apps' verbs; required for `policy`, refused for `library` |
| `autoload` | Off until the desk needs it, like Emacs's autoload: off at start unless a stored flag says on, its file openers count while off; `desk.files` turns it on for a file and off after its last file; default `false`; refused for `library` |
| `provides` | The roles the app can fill (ADR 0104): `role:rail`, `role:agents`, `role:dock`, `role:palette`, `role:settings-ui`; the `desk.roles` setting chooses each role's provider, and a provider not chosen for a role it declares does not mount |
| `view`, `views` | A `view` app's one view inline, or its view files (`.yaml`, `.yml`, `.json`); exactly one of the two. Each is an `AppView`: a universal view or page with its id (`specs/view/v0`, ADR 0103), or a deprecated item view. Each view's id is the app's own: the app's id or one under it (`<app id>.<name>`); the desk leaves out and reports one under another id (ADR 0937). A `pack` may carry them too |
| `pack` | A `pack` app's pack block (`pack.schema.json`, ADR 0108): `services` it is named by, the `apps` it brings (nested under `apps/` in its folder, or on the desk), the commands Apply `opens`, the `profile` it lays out; required for that kind, refused for others |
| `connector` | A `connector` app's connector block (`specs/connector/v0`); required for that kind, refused for others |
| `theme` | A `theme` app's theme block (`theme.schema.json`); required for that kind, refused for others |
| `native` | A `native` app's programs: `binaries` (one per `<os>-<arch>`, inside the folder), `args`, `graceMs`; required for that kind, refused for others, and no `entry` |
| `messages` | The folder of the app's message catalogs, relative to the app folder and never outside it: one `<language>.json` per language (`messages.schema.json`), `en.json` required. The SDK reads them in the desk's language (`ctx.messages`) |

## Messages

A message catalog is one JSON file per language, named by the language (`en.json`, `ko.json`), in the
folder `messages` names (ADR 0250). It maps a message id (dotted camelCase, `greeting.hello`) to a text
or to a plural message. A text's `{name}` is replaced by the parameter of that name; one not given
reads as nothing, and a lookup with no parameters at all leaves the text as written. A plural message has the Intl.PluralRules forms of its language (`zero`, `one`,
`two`, `few`, `many`, `other`; `other` required), and the `count` parameter picks the form. English is
required and complete. Another language may lack ids: a missing id reads in English, and an id English
lacks too reads as the id. The desk's language is the `desk.language` setting: `system` (the OS's
language), `en` or `ko`.

## Libraries

A `library` app is files other apps import: code shared by several apps lives once, and
updates like any app. It runs nothing of its own, so it has no `entry`, no surfaces, no
contributions, no permissions and no `autoload`: its modules run in the frame of the app that
imports them, under that app's grants. The desk installs it like any app and serves its files at
`/<id>/<path>` on the app scheme; the runtime never mounts it, `app.setEnabled` refuses to turn
it off (`unsupported`) and init.yaml's `apps.disabled` does not hold it off, so `app.list`
always reports it enabled. A consumer maps a bare prefix to the library's folder in its page's import
map, for `endue.formats`: `{ "imports": { "@endue-ai/formats/": "/endue.formats/lib/" } }`, then
imports `@endue-ai/formats/<folder>/<file>.js`. Inside a library, modules import each other by
relative paths.

## Native apps

A `native` app is a program of its own, in any language, that the desk starts as a process of its
own when its surface opens or wakes (ADR 0154). `native.binaries` names the program for each
platform as Rust names it (`macos-aarch64`, `linux-x86_64`, `windows-x86_64`, ...): a desk without
one for its own platform, or whose program is missing or not executable, does not load the app.
The program runs in the app's folder with `native.args`, and its environment names the two
connections the desk made for it: the surface (`specs/surface/v0/native.md`) and the bridge, on the
wire of `desk.sock`, where every call is the app's own and its manifest's permissions apply. It
stops when its surface sleeps or closes, the app is turned off or the desk quits: the desk sends
`sleep` or `destroy`, closes both connections and kills it `native.graceMs` later (2000 by default,
100 to 10000) if it still runs. A native app is not sandboxed: it runs as the person, and only its
bridge calls are checked. The runtime mounts native apps only on the compositor's desk.

## Themes

A `theme` app is a theme's values and the font and image files they name: no code, so no `entry`,
contributions, permissions, surfaces or `autoload`. Its `theme` block has the layers every scheme
shares (`type`: font stacks, `scale`, `tracking`, `fonts`; `shape`: `radius` and `density` presets;
`motion`: a `personality`) and a `light` and/or `dark` variant (`colors`: token name to value, the
shell's and Eris's tokens too; `contrast`: its high-contrast changes; `material`: `opacity`, `blur`,
`noise`, `border`, `shadow`; `backdrop`: `color`, `gradient`, `angle`, `image`, `fit`, `glow`;
`terminal`: sixteen `ansi` colours; `paper`: the `surface`, `text`, `textMuted` and `border` of the page a
person's document sits on, Ink's when left out). Every layer has a default and a missing scheme falls back to the
desk's own theme, so a palette alone is a theme. Numbers are bounded and presets are names, so any
valid theme stays usable. Assets are `.woff2` fonts and `.png`, `.jpg` or `.webp` images (no SVG,
which can carry script) inside the folder, at most 2 MiB each and 8 MiB together; `desk app
validate` checks them. The desk installs a theme like a library: always on, never mounted, served at
`/<id>/<path>`; `desk.theme.active` picks the one in force, and installing one does not apply it.
`contributes.themes` stays what it was: token sets of policy apps that always layer underneath.

A theme market is an index (`ThemeIndex`: `format: "desk-theme-index/1"` and `themes`) and the
`.desk-theme` bundles it lists. Each entry has what a gallery card shows (`id` inside `market.`, `name`,
`version`, `description`, `author`, `license`, `tags`, up to five `preview` colours) and the bundle's
`url` (https, or a path relative to the index without `..`), `sha256` and `size` (16 MiB at most).
`desk.theme.markets` lists the indexes the desk reads, the first market that lists an id winning; the
first one is `market/themes/index.json` in this repository, where publishing is a pull request that
`scripts/theme-market.mjs` checks.

A desk reads a theme index as it reads a market index (`specs/market/v0`, ADR 0934): a field it does
not know is ignored, an entry it cannot read or whose `needs` names a field it does not read is left
out alone and named in `problems`, and `format`, the 500-theme limit, `sha256`, `size`, `url` and the
bundle stay strict. Desks 0.8.1 and older refuse the whole index for one field they do not know, so
this repository's `market/themes` and `market/design-systems` keep to what they read
(`scripts/market-compat.test.mjs`).

## Contributions

Every enabled app may contribute; a `policy` app does nothing else. The runtime layers them in this
order, each layer over the one before: the built-in `desk.*` policy apps, the other apps in
`app.list` order, `init.yaml` settings, the active profile, then changes made while endue runs.

| Section | Like (Emacs) | A later layer |
| --- | --- | --- |
| `commands` | `defun` + `interactive` | adds commands; ids start with the app id |
| `commands[].runs` | `defalias` | makes the command an alias the desk answers: it runs `runs.command` with `runs.args`, the caller's args merged over them key by key |
| `commands[].irreversible` | `disabled-command-function` | marks a command that cannot be taken back: an agent's call of it waits for the person's approval as often as their approval level says, a person's never (ADR 0078, ADR 0464) |
| `commands[].risk` | none | says why an irreversible command waits: `local` (only what the person keeps changes, nothing is lost), `send` (someone else sees it), `destructive` (it deletes what cannot be put back) or `runs` (it runs code that may do anything). At the level `important` a `local` command runs without a card; one without a risk always waits (ADR 0464) |
| `commands[].undo` | `undo` | names the command, also the app's, that undoes this one: each `ok` answer lands on the desk's undo stack, and `cmd.undo` runs the inverse with `{ args, result }` (ADR 0077) |
| `commands[].description`, `args`, `result` | docstring, `interactive` spec | say what the command does, a JSON Schema of its args (the core checks every `cmd.invoke` against it) and one of its answer; `cmd.list` shows them |
| `commands[].agent`, `readOnly` | none | offer the command to agents as a tool (`cmd.tools`, the desk's brain turns; it needs a description), and say it only reads; never `readOnly` with `irreversible` (ADR 0088) |
| `keys` | `global-map` | rebinds a key; `"command": ""` unbinds it |
| `display` | `display-buffer-alist` | is asked first; the first matching rule decides |
| `files` | `auto-mode-alist` | is asked first; the first matching pattern decides |
| `themes` | `load-theme`, `defface` | adds themes; the one for the scheme and contrast in force applies |
| `settings` | `defcustom` | declares its own keys (they start with the app id) with a `kind` and a default, optionally `choices`, `minimum`, `maximum` and `pattern`; `renamed` lists the setting's earlier full names. The core checks every value against them and a value that fails falls back to the layer below (ADR 0080) |
| `profiles` | `init.el` | adds profiles; a profile with the same id replaces the earlier one |
| `paletteProviders` | `consult-buffer-sources` | adds a group after the earlier layers' groups; commands start with the app id |
| `computerVerbs` | none | adds a connector for another app (`app` its bundle id, `names`, `verbs` with their `paths`), read by hands-free use and `computer.do` as the built-in ones are; one for the same app replaces the built-in one (ADR 0475) |

An alias (`runs`) is how a data-only app (`view`, `policy`) offers a command: the desk registers it
while the app is on and runs its target as `desk`; a UI app's command with `runs` is the desk's
too. A palette provider `{ command, title }` is asked on every change of a typed query of two characters
or more: the palette runs its command with a `PaletteQuery` (`query`, `limit`) and lists the
`PaletteResults` it answers under `title`, after the commands. Each `PaletteResult` has an `id`, a
`title`, an optional `detail` and `kind` (a short lowercase word: an item kind for items), and one to
eight `actions` (`{ command, title, args? }`): Enter runs the first, Mod+Enter the second.

## Permission vocabulary

| Permission | Scope | Covers |
| --- | --- | --- |
| `fs:read` | `paths` | `fs.read`, `fs.list`, `fs.watch` |
| `fs:write` | `paths` | `fs.write` |
| `fs:work` | `folders`, `access` | Eris's work in a folder the person gave a conversation, through the desk's own `desk.work.*` commands (ADR 0892): with `read` she reads and searches it and runs programs that change nothing there, with `edit`, which covers `read`, she also changes its files. Held by `agent:eris` alone, inside `agents.eris.allow`: an app or another agent that asks for it is refused, and it is neither `fs:read` nor `fs:write` |
| `proc:spawn` | `commands`, `pty` | `proc.spawn`, `proc.write`, `proc.resize`, `proc.kill` |
| `net:fetch` | `hosts` | `net.fetch` |
| `net:connect` | `hosts` | `net.connect`, `net.send`, `net.close` and their `net.data` and `net.closed` events; a host with a port covers that port only, one without every port |
| `db:connect` | `hosts` | `db.open` to those hosts, and `db.run`, `db.script`, `db.describe`, `db.fetch`, `db.copy`, `db.cancel`, `db.close`, `db.list` and the `db.*` events on the caller's own sessions; a host with a port covers that port only, one without every port. Declared for a host and port, it lets an app keep a password for them with `db.passwords.set`, which `db.open` uses by `passwordRef` under the grant (ADR 0311). `net:connect` does not cover `db.*`, nor `db:connect` a socket; agents are refused (ADR 0281) |
| `audio:capture` | `wakeWord` | `audio.capture.start` (with `transcribe`), `audio.capture.stop`, `audio.heard` and `audio.wake` events; `audio.speaker.learn`, `audio.speaker.check` and `audio.speaker.forget`; `audio.turn.check`; with `wakeWord`, `audio.wake.learn` and `audio.wake.forget` |
| `ui:surface` | none | `ui.surface.open`, `ui.surface.close`, `ui.surface.snapshot` (its own surfaces) |
| `ui:notify` | none | `ui.notify` |
| `app:manage` | none | `app.list`, `app.setEnabled`, `app.changed` events |
| `brain:converse` | none | `brain.say`, `brain.turn` events for the caller's own turns |
| `cmd:invoke` | `ids` | `cmd.invoke`, `cmd.list` of the commands the ids cover |
| `cmd:advise` | none | Hooks on other callers' commands; reserved, no v0 method uses it |
| `settings:read` | `keys` | `settings.get` and `settings.list` of other callers' keys, their `settings.changed` events |
| `log:read` | none | `log.tail`, `log.entry` events |
| `events:subscribe` | `names` | `events.subscribe` to the named events about every caller |
| `perm:manage` | none | `perm.list`, `perm.answer`, `perm.revoke` of any grant, `perm.prompt` events |
| `data:read` | `kinds`, `sources` | Items of the index through `data.*` (served from #103 on); absent `kinds` or `sources` mean all |
| `connector:manage` | none | Connector instances through `connector.*`: list, connect, disconnect, pause, sync (from #103 on) |
| `view:manage` | none | The person's views through `view.*`: list, open, save, remove (from #103 on) |
| `shell:open` | `schemes`, `paths` | `shell.open` of URLs whose scheme is in `schemes` (`http`, `https`, `mailto`), and of reveals of files under `paths`; at least one of the two |
| `studio:manage` | none | The person's endue AI agents and spaces through `studio.*` (`studio.agents.*`, `studio.catalog.*`, `studio.conversations.list`, `studio.spaces.*`), under the desk's endue ID (ADR 0122, ADR 0129) |
| `computer:see` | `apps` (optional) | Screenshots, displays, windows, running apps, accessibility trees and the OS permissions through `computer.*` (ADR 0123); `apps` limits it to those bundle ids' windows and trees |
| `computer:control` | `apps` (optional) | Mouse and keyboard input, accessibility actions, launching, activating and quitting apps and the stop through `computer.*`; `apps` limits it to input to those apps. An agent's every act waits for approval (ADR 0078) |
| `system:read` | none | The output volume and mute, the appearance and the power source through `system.state` (ADR 0465) |
| `system:control` | `groups` | `system.set` and `system.act` in the named groups: `sound`, `appearance`, `display`, `session`, `power`; a grant covers only its groups. An agent's restart, shut-down and log-out wait for approval (ADR 0078) |
| `clipboard:read` | none | The system clipboard through `clipboard.read`: text, copied files' paths and a copied picture; a concealed or transient entry is never read out (ADR 0480). Agents read through `desk.clipboard.read` instead |
| `clipboard:write` | none | Text onto the system clipboard through `clipboard.write`, and the earlier text back through `clipboard.restore` (ADR 0480) |
| `web:browse` | `hosts` (optional) | `web.open`, `web.place`, `web.load`, `web.go`, `web.focus`, `web.close` and `web.changed` events for the caller's own web views (ADR 0216); `hosts` limits a view's own page to those hosts, absent covers every http and https site |
| `web:control` | `hosts` (optional) | `web.read` and `web.act` on the caller's own web views (ADR 0272): the page's text and what can be pressed or filled in on it, and scrolling, pressing, typing and choosing in it; `hosts` limits it to pages on those hosts, absent covers every page its views show |

Paths are absolute or rooted at `~`, `${app}`, `${workspace}` or `${home}`, with `*` within a segment
and `**` across segments. `shell:open` schemes are the three the core ever opens: a scope narrows them,
never widens them, and its `paths` are only shown in the file manager, never opened. Hosts are names with an optional port, or `*.domain` for subdomains. Commands
are program names or absolute paths, without arguments.

Command ids are lowercase and dotted (`eris.say`); in `ids`, `*` matches any run of characters, dots
included, so `*` covers every command and `eris.*` every command under `eris.`. Setting keys are
`owner/key` (`endue.eris/voice`), with `*` matching within one part: `endue.eris/*`, `*/*`. Event names
are the six that `events.subscribe` accepts: `app.changed`, `perm.changed`, `cmd.changed`,
`cmd.invoked`, `settings.changed` and `log.entry`. Item kinds are the nine of `specs/item/v0`; sources
are connector app ids, with `*` matching like command ids (`endue.*`). There is no `data:write`:
changes go through the connectors' commands (ADR 0032).

`vectors/` holds valid and invalid manifests and permissions for the contract tests.
