# apps/theme-pebble

`endue.theme-pebble`, "Pebble": the desk's own colours, worn smooth, with round corners and wide,
light shadows. A `theme` app (ADR 0056, ADR 0057): no code and no files, only the `theme` block in
`app.json`.

| Layer | What it sets |
| --- | --- |
| Shape | `round`: corners of 6, 12, 18 and 24 px. A window's corners are 18 px, a popover's 12 px, and the floating bars are near capsules, since the shell works their shape out from these tokens |
| Shadows | three per scheme, wider and lighter than the desk's own: 8, 40 and 72 px of blur |
| Palette, type, motion, material, backdrop, paper | none of its own: every colour stays the desk's |

The compositor draws a window's corners and its shadow from the same tokens, so the windows follow
with no setting of their own. In high contrast it carries the desk's own high-contrast colours, and
the theme gate checks them as it does every theme's. With the desk's own look in force nothing
changes: the theme applies only once it is named. It goes with the Soft design system
(`endue.design-soft`), which makes the buttons pills.

Choose it with `desk.theme.use` (`{ "id": "endue.theme-pebble" }`) or `desk.theme.active:
endue.theme-pebble` in `init.yaml`. Licence `Apache-2.0`.

```bash
pnpm exec vitest run apps/theme-pebble
cargo run -p desk-cli -- app validate apps/theme-pebble
```
