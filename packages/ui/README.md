# @endue-ai/ui

The shared endue design system, endue.ai/design's (ADR 0265): semantic colors and scale, base page styles
and patterns, and framework-free custom elements. The shell and app frames read the same `--desk-*`
properties; a theme restyles both. See [the guide](../../docs/design-system.md) and ADR 0022.

## Public API

- `@endue-ai/ui` (DOM-free): `tokens`, `colors`, `scale`, `material`, `terminal`, `cssVariables(theme?)`,
  `propertyOf(name)`, `tokensCss(theme?)`, `MOTION_TOKENS` and their types, `NAME`.
- `@endue-ai/ui/theme` (DOM-free, not in `ui.js`): `compileTheme(theme, scheme, url?)` turns a theme
  block into tokens, fonts and preview colours; `gate(tokens, { high?, fallback? })` fixes contrast by
  OKLCH lightness; `parseColor`, `contrast`, presets; `extractColors({ width, height, data })` (k-means in
  OKLab) and `paletteFrom(colors, scheme)` make a gated palette, the most saturated as primary.
- `@endue-ai/ui/tokens.css`: defaults; `@endue-ai/ui/base.css`: the kit, then `patterns.css`, `forced-colors.css`.
- `@endue-ai/ui/elements`: `defineElements()`, `elements` (by tag name) and their classes: `desk-button`,
  `desk-input`, `desk-list`, `desk-dialog`, `desk-menu`, `desk-toast`, `desk-table`, `desk-agenda`, `desk-stat`,
  `desk-card`, `desk-markdown`, `desk-progress`, `desk-edit-tier`, `desk-universal-view`, `desk-agent-session`
  (a `SessionView` and a slotted composer), `desk-icon` (`name`, `size`, `label`; the root's `ICONS`).
- Universal views (ADR 0087, `specs/view/v0/universal.schema.json`): `@endue-ai/ui/universal` (also in the root)
  reads entries into rows (`rowsOf`) and models `timelineOf`, `calendarOf`, `kanbanOf`, `listOf`, `textOf`,
  `chatOf`, `agentOf`, `attentionOf` (ADR 0542), `chartOf` (a series per group, five at most, ADR 0637).
  `<desk-universal-view>` draws them: `view`, `data`, `type`, `time-zone`, `state`, `seen`, `params`, `facets`
  (ADR 0544); fires `desk-select`, `-move`, `-send`, `-type`, `-action`, `-command`, `-facets` (the entries in view).
- `desk-progress`: `label`, `value`, `max`, `detail`, `cancelable`, `delay` (300ms), fires `desk-cancel`;
  `desk-edit-tier`: `tier` (`EDIT_TIERS`), `format`, `label`, `detail` (ADR 0071). `just build-ui` builds
  `dist/ui.js`, `ui.iife.js`, `tokens.css`, `base.css` (served under `/_desk/`) and the source tokens.

```html
<link rel="stylesheet" href="/_desk/tokens.css" /> <!-- and the theme's scrollbars and controls -->
<link rel="stylesheet" href="/_desk/base.css" />
<script type="importmap">{ "imports": { "@endue-ai/ui": "/_desk/ui.js" } }</script>
<script type="module">import "@endue-ai/ui";</script>
<desk-button variant="primary">Save</desk-button>
```

## Testing

`pnpm exec vitest run packages/ui`: tokens, theme, sheets, builds, universal models and elements on a DOM fake.
`just test-e2e packages/runtime/e2e/design-system.spec.ts` checks the sheets in Notes, `forced-colors.spec.ts` the kit.
