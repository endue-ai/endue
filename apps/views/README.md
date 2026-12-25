# apps/views

`desk.views`, the view engine (ADR 0032): it turns a view file (`specs/view/v0`) into a surface, on the
public SDK only. A UI app on one hidden overlay, like `desk.palette`. It reads views only over the
bridge (`view.get` under `view:manage`), binds each `requires` entry to an instance from
`connector.list` (the one candidate, the `bindings` it was given, or `desk.palette.pick`), runs every
binding through `data.query` and keeps it live with `data.subscribe`, and draws with `@endue-ai/ui`.

| Command | What it does |
| --- | --- |
| `desk.views.open`, `.list`, `.read` | Agents open or read saved views with `{ id, params? }` and list them by ID. Reads answer item sections. The window remembers accounts picked per view and can pass temporary bindings or a notice (ADR 0389). |
| `desk.views.preview` | `{ view, note? }`: a proposed view drawn as given in a floating card with Apply, Try again (a correction) and Discard; answers `{ choice, correction? }` like a pick; Escape is Discard; without `view` it shows the one that waits (ADR 0073) |
| `desk.views.close` | `{ id? }`: ends its subscriptions and hides it (Escape, and the desk, with `aside`, when the person asks for an app's window: a preview that waits is only hidden); with `id`, only that view |
| `desk.views.reconnect` | `{ connector, instance }`: `connector.sync` (the Reconnect button) |
| `desk.views.request-access` | `{ kinds, sources }`: `perm.request` for that `data:read`, then queries again |
| `desk.views.open-original` | `{ url }`: `shell.open` of the item's URL (http, https, mailto); a refusal is said in a toast |

Components: `list`, `table` (sortable columns), `agenda` (its day, a now-line), `stat`, `markdown`,
`card` and `chart` (`<desk-universal-view>`: a metric's points per series, else counts per `groupBy`,
ADR 0637), in `grid`, `split`, `stack` and `tabs`. `calendar`, `kanban` and `detail` say they come later. Each draws its state in `data-state`, never a blank: `loading`, `ready`, `empty`, `stale` and
`error` (with Reconnect), `denied` (Ask for access), `unbound`, `placeholder`. `unbound` names the
installed connectors that could bring it, with Connect a source, or says no installed connector brings
it, with no button. Enter runs an item's first action; `.` and a right click open its actions. Under
480 px it draws compact.

| Permission | Why |
| --- | --- |
| `data:read` | Read the items its views bind; an app's view reads, runs and opens links with that app's grants too (ADR 0948) |
| `connector:manage` | List instances to bind requires, follow their status, sync on Reconnect |
| `view:manage`; `shell:open` (http, https, mailto) | Read the views it opens and follow changes to them; open an item's link |
| `cmd:invoke` (`*`) | Run the actions views name, `desk.palette.pick` and its own commands |

| File | Purpose |
| --- | --- |
| `ui/engine.js`, `ui/buttons.js`, `ui/preview.js`, `ui/for-view.js` | The controller: open, bind, query, subscribe, events, commands; the buttons; the preview's answer; the one path of calls made for a view (ADR 0948) |
| `ui/components.js`, `ui/present.js` | Layout models and component states; what each element shows |
| `ui/template.js`, `ui/resolve.js` | Templates and the clock; requires against instances |
| `ui/draw.js`, `ui/render.js`, `ui/main.js` | The DOM: containers, components, keys, menu, density |

`pnpm exec vitest run apps/views`; `cargo run -p desk-cli -- app validate apps/views`.
