# market/design-systems

The desk's first design system market (ADR 0091): `index.json`, a `ThemeIndex`
(`specs/app/v0/theme-index.schema.json`) whose entries are of `kind: design-system`, and the
`.desk-design` bundles it lists. Desks read it from
`https://raw.githubusercontent.com/endue-ai/endue/main/market/design-systems/index.json`, the default of
the setting `desk.design.markets`, and the design system studio's Market tab shows its
design systems: Preview downloads one and shows it on the whole desk, Install brings it in with its
sha256 checked.

## Publishing a design system

To offer a design system, open an issue with its `.desk-design` bundle attached (steps 1 and 2). The team checks it and
publishes it with its index entry (steps 3 and 4).

1. Make it in the design system studio (tune a copy, or describe it) and export it, or write a
   design-system app folder and export it with `desk.design.export`. A design system holds no
   colours, so it passes the theme gate under every theme.
2. Give it an id inside `market.` (`market.<name>`), a version, `designSystem.author` and
   `designSystem.license` (an SPDX expression). Name only what differs from the endue design system.
3. Put it here as `<name>.desk-design` and add its entry to `index.json`: `id`, `name`, `version`,
   `kind: design-system`, `description`, `author`, `license`, `tags`, up to five `preview` colours,
   `url` (the file name), `sha256` and `size` (`shasum -a 256 <file>`, `wc -c <file>`).
4. Run `node scripts/theme-market.mjs` (part of `just check`).

An update is a new `version` with its new bundle, `sha256` and `size`, as for themes.

## What older desks read

Desks 0.8.1 and older read `index.json` as one strict document: one field they do not know, on the
index or on any entry, and they list nothing from this market. Later desks ignore such a field and
leave out only an entry they cannot read (ADR 0934), but until the older desks are gone this index
and its bundles add no field, not even `needs`, that 0.8.1 does not know.
`scripts/market-compat.test.mjs` (part of `just test`) checks them against that tag's schemas.
