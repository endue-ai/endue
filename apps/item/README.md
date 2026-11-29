# apps/item

`desk.item`, one item in endue: a `view` app, data only, whose one view is a universal `detail`
view inline in `app.json` (`specs/view/v0`, ADR 0103). The palette's Open in endue shows it
(`desk.views.open { id: "desk.item", params }`); `desk.universal` draws it, and nothing here runs.

| Param | What it names |
| --- | --- |
| `connector` | The item's connector, `source.connector` (`desk.fixtures`) |
| `instance` | Its instance, `source.instance` (`default`) |
| `id` | Its id within that source |

Its source is an items query with no `kinds` and no `sources`: `where` matches `source.connector`,
`source.instance` and `id` to the three params (`{params.<name>}`, filled when it loads), `limit: 1`.
The detail shows the item's fields as label and value rows, its roles first (title, text, when);
when the item is gone, "This item is not in endue any more."

```bash
pnpm exec vitest run apps/item
cargo run -p desk-cli -- app validate apps/item
just test-e2e e2e/palette-items.spec.ts
```
