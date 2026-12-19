# apps/launcher

`endue.launcher` ("Launcher"): a grid of the apps a person opens by hand and a field that finds
every app that opens on the desk, over the whole app. A built-in UI app in the community folder
format, on the public SDK and bridge only. It is how an app is opened on screen since the desk has
no dock (ADR 0217); the palette opens apps too.

| Does | How |
| --- | --- |
| Shows | `endue.launcher.open`: the button at the top of the account bar (bottom left), `Mod+Alt+L`, or the palette; the same command puts it away |
| Lists | Recent (what was opened from here, six at most, kept in its store), then two parts by name: every day, and more apps (any app the lists in `ui/model.js` do not name). The apps something else opens (a viewer with its file, what Eris works with, the desk's settings) have no tile, and one line says a name finds them (ADR 0827). A tile is for a UI app whose first surface is `center`, `floating` or none: not the desk's edges and overlays, not itself |
| Names | Each app as its window is titled in the desk's language (`desk.apps.names`, ADR 0808); its manifest's name still finds it |
| Filters | As you type, in one list over every app, the ones without a tile too: names that start with it, then names that hold it, then ids |
| Opens | Enter on the selected tile or a press on any: `desk.apps.open`, which turns on an app that is off and brings a window under others forward |
| Moves | The arrows through the grid (left and right stay the field's while it holds text) |
| Goes away | Escape, a press on the ground around the grid, or opening an app |

A tile shows the icon its app names in its manifest (`icon`, one of the desk's set, drawn by
`<desk-icon>`), or the app's letters when it names none. An app that failed to load keeps its tile,
dashed, and says why it cannot open.

| Permission | Why |
| --- | --- |
| `app:manage` | `app.list`: what is installed, on or off, ready or failed |
| `cmd:invoke` (`desk.apps.open`, `desk.apps.names`) | Open the app chosen; name the apps in the desk's language |

| File | Purpose |
| --- | --- |
| `ui/model.js` | Which apps get a tile and their names, the parts, the filter, the Recent row, the arrows' steps (no DOM, tested) |
| `ui/launcher.js` | Show and hide, what is typed, the selection, opening and remembering |
| `ui/view.js`, `ui/main.js` | The field, the Recent row and the parts; the SDK joined to the behaviour |

```bash
pnpm exec vitest run apps/launcher
cargo run -p desk-cli -- app validate apps/launcher
```
