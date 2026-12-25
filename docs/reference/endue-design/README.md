# endue.ai/design, the published tokens

`tokens.json` is a copy of the tokens the endue design system publishes at
<https://endue.ai/design/tokens.json>: the role colours of Ink (light) and Stone (dark), the type scale,
spacing, radius, shadow and motion. It is source material, unchanged. Its `meta.synced` says when the
site last took its values in; this copy was taken on 2026-12-14.

The desk's endue theme follows these values (ADR 0265). Nothing loads from the site at run time: a
change there reaches the desk through this file and a release.

- `apps/theme/tests/design-source.test.ts` holds every role colour and shadow of the endue theme, in
  both schemes, to the value this file gives the same role, and lists what the desk keeps apart and why.
- To refresh: replace `tokens.json` with the published file, run
  `pnpm exec vitest run apps/theme`, and move the values the test names in `apps/theme/app.json` and
  `packages/runtime/src/core/colors.ts` (dark values also in `packages/ui/src/tokens.ts`, then
  `just build-ui`).
