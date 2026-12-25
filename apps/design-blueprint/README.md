# apps/design-blueprint

`endue.design-blueprint`, "Blueprint". A `design-system` app (ADR 0090): no code, only the `designSystem`
block in `app.json`.

A drafting table: square corners, semibold caps on buttons, outlined actions, underlined fields and tabs, a brand bar on the active row.

It names only what differs from the endue design system; every other component keeps the endue choice.
It works with any theme: the theme gives the colours and steps, this picks which of them each component
uses, so contrast stays the theme gate's.

Choose it in the design system studio, with `desk.design.use` (`{ "id": "endue.design-blueprint" }`), or
`desk.design.active: endue.design-blueprint` in `init.yaml`.

```bash
pnpm exec vitest run apps/design-blueprint
cargo run -p desk-cli -- app validate apps/design-blueprint
```
