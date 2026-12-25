---
name: design-ui
description: Build or change any UI of the desk (an app page, the shell, an @endue-ai/ui element, a theme or design system) on the endue design system of endue.ai/design, then run its checks. Use as /design-ui <path or issue>, and follow it whenever a change touches CSS, HTML or what a page draws.
argument-hint: <path or issue>
---

# design-ui

The argument names what you are changing: $ARGUMENTS. The desk's look is one system (ADR 0056, ADR 0090,
ADR 0265): theme tokens, then component tokens, then the kit and elements, then the page. A page that
stays inside it follows every theme, design system, scheme and contrast setting without a change.

## Before you start

1. Read `docs/design-system.md` whole: the principles, the screen check, the colour roles, the
   components and the page patterns. Its examples are what to copy.
2. Read the page's current CSS and HTML whole, and `examples/app-hello-ui` for the smallest page. For
   what a person fills in, chooses or presses (a form, a switch, a list to pick from, a day, files),
   read `docs/design/forms.md`. For what asks first, stands beside a list or says that something was
   done (a dialog, a sheet, a banner, a toast), read `docs/design/overlays.md`. For what is found, gone
   through or told (a way, a tree, pages, a finder, who it was, a history, stages), read
   `docs/design/browse.md`. For a page that answers at a glance (numbers, options, a chart, a slider),
   read `docs/design/answers.md` and `examples/app-hello-answer` too.

## Steps

1. **Sheets.** An app page links `/_desk/tokens.css` and `/_desk/base.css` (every sheet that
   `packages/ui/src/sheets.ts` names) and imports `@endue-ai/ui` for the elements. The desk's own
   windows have the kit's controls and forms too (`packages/runtime/src/desk.css`), the shell's own
   `packages/runtime/src/shell/kit.css`, and the answer parts for Eris's answers.
2. **Controls are components.** Use the elements (`<desk-button>`, `<desk-input>`, `<desk-menu>` …) or
   the kit classes (`.desk-btn`, `.desk-field`, `.desk-tabs`/`.desk-tab`, `.desk-row`, `.desk-chip` …) on
   native controls. Pick the semantic variant and leave its look to the design system: one `primary` per
   group, `danger` for what destroys, `quiet` in toolbars, the default (outline) for the rest. A field
   has its name in a `.desk-form-field`; a switch (`.desk-check` with `role="switch"`) acts now and stays
   so, a check is a pick that waits; a long list is `combobox`, a day `dateField`, dropped files
   `fileDrop`, a panel beside its button `popover`. Never a `<datalist>` alone: no page can style it.
   What cannot be undone asks with `confirmDialog`; what can is done at once, and its `toast` has "Undo".
   Never a modal of a `<div>`: it has no focus of its own. A tree is flat rows with `treeKeys`, never
   nested lists with keys of their own; a person's mark is `.desk-avatar`, never a colour from a name.
3. **Patterns before new CSS.** Header, hairline list, callout, filter chips, keycap, status dot, star,
   skeleton, spinner, empty state and error are in `patterns.css`; a lead, numbers, facts, options, a
   chart's figure, a slider, ticks and steps are the answer parts. A sidebar beside a pane, stats, a
   table on its own surface, badges with a tone and code (`.desk-code`) are in `nav.css` and `data.css`
   (`docs/design/pages.md`). Write page CSS only for layout.
4. **Values are tokens.** Colour, font family, text size, radius and duration come from `--desk-*`
   tokens only; derive colours and radii with `color-mix()` and `calc()` over them, never a text size.
   Spacing sits on the 4px grid (`--desk-space-*`). A file's own colours carry a `theme: content` mark.
5. **Text and icons.** UI text is `text-sm` (14px) in `text`; secondary text `text-xs` (12px) in
   `text-muted`; `text-2xs` (11px) only for count badges, rail labels and calendar axes; a page header
   `text-lg` at 600 (`.desk-header`). Names, titles and values are `text`. A table, the terminal or a
   code editor is a dense view: it keeps its sizes and its stylesheet says `type: dense`. Icons are
   `<desk-icon>` from the set at 12, 14, 16 or 20; a missing one is added to the set, and a chart or a
   logo as supplied carries `icon: own`. Where the page names an app, its mark stands before the name:
   `appMark(appFace(app), size)` of `@endue-ai/ui`. An app names its own `icon` in `app.json`, and the icon
   brings the colour of the work it tells (`docs/design/app-marks.md`).
6. **The rules.** Selection is the hover surface, never `primary`. `--desk-star` is only on `.desk-star`,
   where an agent is at work, and an app's hue only on its mark; loading data is a spinner or skeleton.
   Status is a sentence first, then a
   badge or dot; a coloured surface only for a warning, a failure or what needs the person. Only
   floating things get a shadow. Links are underlined. Nothing moves on its own but the star.
7. **Words.** Sentence case; a button is a verb ("Save", "Reconnect"); a confirmation names the action,
   never "OK"; a placeholder is an example, not the label; "endue" is lowercase. A failure is drawn by
   `@endue-ai/ui` (`docs/design/errors.md`): `showError(place, { ...caught(error, title), retry })` where the
   thing would be, `showStatus(line, caught(error, title))` in the app's status line, `showFieldError(field,
   line, said)` under a field, `worded(said, error)` to throw on. The page says what happened, the error's
   kind why and what to do, and its own text stays behind Details, never in the title.
8. **Something is missing.** A role, a component or an option the system lacks is a change to the
   system, not to the page: spec first (`specs/app/v0/design-system.schema.json` for a recipe
   option), then `packages/ui` (`tokens.ts`, `design/catalogue.ts`, `design/compile.ts`, the kit),
   `apps/theme` and the built-in themes for a colour, `just codegen`, `just build-ui`, docs, and an
   ADR (`/add-adr`) when it is hard to reverse. Never a literal in the page instead.

## Checks

Run before every push and put the results in the PR body:

- `node scripts/ui-lint.mjs`, `node scripts/ds-lint.mjs`, `node scripts/type-lint.mjs` and
  `node scripts/icon-lint.mjs`: no new literal, no native control without a kit class, no text size off
  its role, no icon outside the set (the baselines only go down: `--update` after removing some).
- `pnpm exec vitest run packages/ui apps/theme` and the touched app's tests (an app without a
  ui-lint baseline keeps a `tests/theme.test.ts`).
- `just test-e2e packages/runtime/e2e/answer-kit.spec.ts` when an answer part or its guide changed, and
  `forms.spec.ts` with `forced-colors.spec.ts` when a control, a form part or theirs did.
- The screen check of `docs/design-system.md` in dark and light, high contrast and reduced motion, and at
  360px wide. Browser checks run only through `just test-e2e` (for example
  `just test-e2e packages/runtime/e2e/design-system.spec.ts`), never `playwright test` directly.
