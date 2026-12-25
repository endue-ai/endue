# market/views

The endue market's views (ADR 0107): `index.json`, a `MarketIndex` (`specs/market/v0`), and the
`.desk-app` bundles it lists, each a view app (`kind: view`, data only). Desks read it from
`https://raw.githubusercontent.com/endue-ai/endue/main/market/views/index.json`, the default of the
setting `desk.market.indexes`, and Settings, Market lists its views with every other kind.

## Publishing a view

To offer a view, open an issue with its `.desk-app` bundle attached (steps 1 and 2). The team checks it and
publishes it with its index entry (steps 3 and 4).

1. Write a view app (`app.json` with `kind: view` and its `view`, `specs/view/v0`) and check it
   with `desk app validate <dir>`.
2. Give it an id inside `market.`, a version and a licence (SPDX).
3. Put it here as `<name>.desk-app` (`{ "format": "desk-app/1", "manifest": …, "files": {} }`)
   and add its entry to `index.json`: `id`, `kind: view`, `name`, `version`, `description`,
   `publisher`, `license`, `tags`, `url` (the file name), `sha256` and `size` (`shasum -a 256 <file>`,
   `wc -c <file>`), `permissions` (as the manifest asks) and `engines.desk`.
4. Run `node scripts/theme-market.mjs` (part of `just check`).

An update is a new `version` with its new bundle, `sha256` and `size`. A desk asks again before it
installs an update that asks more permissions than the version it has.

## What older desks read

Desks 0.8.1 and older read `index.json` as one strict document: one field they do not know, on the
index or on any entry, and they list nothing from this market. Later desks ignore such a field and
leave out only an entry they cannot read (ADR 0934), but until the older desks are gone this index
and its bundles add no field, not even `needs`, that 0.8.1 does not know.
`scripts/market-compat.test.mjs` (part of `just test`) checks them against that tag's schemas.
