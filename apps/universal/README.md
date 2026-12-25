# apps/universal

`desk.universal`, Universal View (ADR 0087, ADR 0102, ADR 0103): opens, previews and builds universal views
(`specs/view/v0/universal.schema.json`) on a hidden overlay, with the public SDK only, as a community
app would. The desk, Eris, agents and the palette use it by command instead of writing an app.

| Command | What it does |
| --- | --- |
| `desk.universal.open` | `{ view }`, `{ id }` (a saved or an app's view, or a page of them: ADR 0103), `{ file }`, `{ url }` or `{ data }`; `type`, `title`, `params` (what `{params.<name>}` reads) and `notice` (a line with an action, such as Undo). Opened again under the id and params it is drawn with, it keeps the element and data |
| `desk.universal.build` | The view builder: a source (file, URL, command, items), a shape, the field each role reads, a live preview, then Save as `~/.desk/views/my.<slug>.yaml` (view.save); `{ id }` edits a saved one; as it was left when the desk put it aside |
| `desk.universal.drafting`, `desk.universal.preview` | Eris's (ADR 0073): the drafting state at once, then `{ view, note }` with Apply, Try again and Discard, answering the choice; without a view, the preview that waits, put aside |
| `desk.universal.folder` | `{ path }`: a folder as universal data (fs.list), newest first |
| `desk.universal.close`, `desk.universal.allow` | Hide it (`{ id }`: only that view; Escape, and the desk, with `aside`, when the person asks for an app's window: the builder and a preview that waits are kept); ask for the permission a source was refused |

| Permission | Why |
| --- | --- |
| `data:read` | An `items` source |
| `fs:read` (`${home}/**`) | A `file` source, view files, `desk.universal.folder` |
| `cmd:invoke` (`*`) | A `command` source, the view's actions, `move`, `send` and the notice's action. A view an agent passes inline takes no `command` source, and a view Eris proposes reads only a read-only one (ADR 0367) |
| `view:manage` | Saved views: `{ id }` and the builder's Save |

A requested preview and the builder's Load ask directly for a refused source and retry it after a grant (ADR 0389). A saved view's ordinary open can show the access action.
Each call for a view names it (`view`): an app's view reads and runs with that app's grants too, an inline one with its opener's, and a refusal of an app's view names the app with no Allow (ADR 0948).
The overlay covers the desk, so Close (top right, "Esc") and a press beside the view leave it; a
source that fails is said in words; a calendar paged to another day reads `{today}` as that day.

| File | Purpose |
| --- | --- |
| `ui/open.js` | The arguments as the view they open; the permission a source is read under |
| `ui/screen.js`, `ui/bar.js` | The page: one view under Eris's bar (drafting, preview, notice) and the permission notice |
| `ui/leave.js`, `ui/words.js`, `ui/clock.js` | Close and a press beside; a failed source in words; the clock a paged calendar moves |
| `ui/build-model.js`, `ui/builder.js` | The builder's model (fields, roles, suggested map, the view) and its page |
| `ui/folder.js` | A folder's entries as universal data |
| `ui/agents.js` | What an agent may hand it: no `command` source in a view passed inline |
| `ui/main.js` | The commands and Escape |

`pnpm exec vitest run apps/universal`; `cargo run -p desk-cli -- app validate apps/universal`.
