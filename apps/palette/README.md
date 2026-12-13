# apps/palette

`desk.palette` searches installed apps, explicitly published app data, commands and the OS
index through the core bridge. Enter opens a result; arrows select; Escape closes. A separate native
window hosts the same UI above other apps, independently of profiles and the main endue window.

- **Global shortcut:** `Cmd+Shift+Space` (macOS), `Ctrl+Shift+Space` elsewhere; Settings › Keyboard
  changes it at once (`desk.palette.shortcut`), `DESK_PALETTE_SHORTCUT` wins, the tray opens it too.
- **In endue:** `Mod+K` goes to the talk line (ADR 0732); the overlay is for picks, args, a desk without one.
- **OS results:** macOS Spotlight (`mdfind`), Windows Search index, Linux `locate` (install and update
  its database). Only indexed paths are searched; a row shows the end of the file's folder, home as ~.
- **App results:** every installed UI app can be launched, including disabled or closed ones.
  Only enabled apps' published documents appear (Notes: open notes; Eris: recent exchanges).
- **Permissions:** `search:read` reads published documents; `search:system` queries/opens OS results.
  `search.replace` writes only the installed caller's own index. Private store values are never scanned.
- **Order:** the first row is the selected one until the arrows move it. Nothing typed: Recent (what
  was run or opened here, `desk.palette.history`, default 50), Apps, then Commands A to Z. Typed:
  apps and commands in one order, whole matches first, then the label (an app's name) before ids
  and keywords; OS results after. A command whose `argsSchema` requires args asks for each in turn
  (free text, or a pick of its `enum`); Enter runs it, Escape steps back one, then out.

App authors publish through `ctx.search.replace([{ id, title, detail?, text?, command?, args? }])`.
Replacement is atomic and persists across restarts; `[]` clears it. Limit: 500 documents / 4 MiB per
app, 16,384 characters of searchable text per document. A command must start with the app id
and be registered by that app; its args arrive only on selection, after the app's UI opens.

| Command | Purpose |
| --- | --- |
| `desk.palette.open` | Search with optional `{ query }` |
| `desk.palette.pick` | `{ title, items: [{ id, label, detail }], free, query }`; resolves the id or cancels |
| `desk.palette.ask`, `.cancel` | Ask `{ command }`'s required args, then run it; close, cancelling a pick |

Providers (`contributes.paletteProviders`) group after the commands, the desk's Windows and Settings
(`desk.windows.find`, `desk.settings.find`) first; Enter runs the first action, Mod+Enter the second.
`desk.palette.items` searches the item index (`data.query`); stale replies drop; one OS query at a time.
```bash
pnpm exec vitest run apps/palette apps/notes packages/app-sdk/src/search.test.ts
cargo test -p desk-core --test search
just test-e2e palette.spec.ts palette-order.spec.ts
```
