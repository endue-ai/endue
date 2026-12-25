# @endue-ai/ui

The shared endue design system, endue.ai/design's (ADR 0265): semantic colors and scale, page styles, patterns and custom elements
without a framework. The shell and app frames read its `--desk-*` properties; a theme restyles both. See [the guide](../../docs/design-system.md) and ADR 0022.

## Public API

- `@endue-ai/ui` (DOM-free): `tokens`, `colors`, `scale`, `material`, `terminal`, `cssVariables(theme?)`,
  `propertyOf(name)`, `tokensCss(theme?)`, `MOTION_TOKENS` and their types, `NAME`; `markdownMarks(line, fence)`, where a line's Markdown stands, for an editor.
- `@endue-ai/ui/theme` (DOM-free, not in `ui.js`): `compileTheme(theme, scheme, url?)` turns a theme
  block into tokens, fonts and preview colours; `gate(tokens, { high?, fallback? })` fixes contrast by
  OKLCH lightness; `parseColor`, `contrast`, presets; `extractColors({ width, height, data })` (k-means in
  OKLab) and `paletteFrom(colors, scheme)` make a gated palette, the most saturated as primary.
- `@endue-ai/ui/tokens.css`: defaults; `@endue-ai/ui/base.css`: the kit, then `patterns.css`, `nav.css` (also alone, ADR 0943), the answer
  parts in `answer*.css` ([guide](../../docs/design/answers.md), ADR 0895; the root's `fillRange(input)` fills a slider) and `forced-colors.css`.
- `@endue-ai/ui/elements`: `defineElements()`, `elements` (by tag name) and their classes: `desk-button`,
  `desk-input`, `desk-list`, `desk-dialog`, `desk-menu`, `desk-toast`, `desk-table`, `desk-agenda`, `desk-stat`,
  `desk-card`, `desk-markdown` (its pictures only where the page's `images(address)` answers a URL), `desk-progress`, `desk-edit-tier`, `desk-universal-view`, `desk-agent-session`
  (a `SessionView` and a slotted composer), `desk-icon` (`name`, `size`, `label`; the root's `ICONS`).
- Failures (ADR 0932, [guide](../../docs/design/errors.md)): `showError(host, panel)`, `errorPanel(doc, panel)`, `showStatus(line, said)`, `showFieldError(field, line, said)`; a panel of what was caught by `caught(error, title)` and `reported(text, title)`; as a text `worded(said, error)`, `failureNotice(error)`, `failureWords(error, language)`; `failureKind(error)`.
- App marks (ADR 0944, [guide](../../docs/design/app-marks.md)): `appMark(face, size, badge?)` draws `appFace({ id, name, icon })`; `hueOfIcon(icon)`, `APP_HUES`; `@endue-ai/ui/marks.css`, in `base.css` too.
- Forms (ADR 0955, [guide](../../docs/design/forms.md)): `controls.css` and `form.css`, in `base.css` too; `combobox(input)`, `dateField(input)`, `monthPicker(host)`, `popover(button, panel)`, `fileDrop(target, take)`. Overlays (ADR 0956, [guide](../../docs/design/overlays.md)): `confirmDialog`, `openDialog`, `toast`. Browsing and records (ADR 0957, [guide](../../docs/design/browse.md)): `treeKeys(tree)`, `pageNumbers(at, count)`, `initials(name)`, `timeOf(at, now, language)`.
- Universal views (ADR 0087, `specs/view/v0/universal.schema.json`): `@endue-ai/ui/universal` (also in the root)
  reads entries into rows (`rowsOf`) and models `timelineOf`, `calendarOf`, `kanbanOf`, `listOf`, `textOf`,
  `chatOf`, `agentOf`, `attentionOf` (ADR 0542), `chartOf` (a series per group, five at most, ADR 0637), `axisOf`.
  `<desk-universal-view>` draws them: `view`, `data`, `type`, `time-zone`, `state`, `seen`, `params`, `facets`
  (ADR 0544), `unit`, `point`, `highlight` (ADR 0894); fires `desk-select`, `-move`, `-send`, `-type`, `-action`, `-command`, `-facets`, `-point` (ADR 0887).
- `desk-progress`: `label`, `value`, `max`, `detail`, `cancelable`, `delay` (300ms), fires `desk-cancel`;
  `desk-edit-tier`: `tier` (`EDIT_TIERS`), `format`, `label`, `detail` (ADR 0071). `just build-ui` builds `dist/ui.js`, `ui.iife.js`, `tokens.css`, `base.css` (served under `/_desk/`) and the source tokens.

```html
<link rel="stylesheet" href="/_desk/tokens.css" /> <!-- and the theme's scrollbars and controls -->
<link rel="stylesheet" href="/_desk/base.css" />
<script type="importmap">{ "imports": { "@endue-ai/ui": "/_desk/ui.js" } }</script> <!-- then import "@endue-ai/ui" in a module -->
<desk-button variant="primary">Save</desk-button>
```

## Testing

`pnpm exec vitest run packages/ui`: tokens, theme, sheets, builds, universal models and elements on a DOM fake. `just test-e2e` with `design-system.spec.ts`: the sheets in Notes; `forced-colors.spec.ts`: the kit; `answer-kit.spec.ts`: answers.
