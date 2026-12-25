---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris answers with a card beside her, and charts draw a few series

## Context and Problem Statement

Some answers are easier seen than said: this week's rain in two cities, three prices side by side, a
trend. Eris can only speak and write lines under her (`said.ts`), and a view she proposes
(`desk.propose`, ADR 0073) is a whole surface with Apply, Try again and Discard, too much for an answer
that matters for a minute. Universal views draw a chart of one series (ADR 0103), and the item view's
`chart` component still says it comes later. How does Eris show such an answer, keep it when the
person asks, and how does a chart compare a few series?

## Decision Drivers

* Next to her, where her words already are, and gone on its own
* Kept only when the person asks, in words, as every answer to Eris in this epic is given
* One chart for item views and universal views, in the theme's colours in light and dark
* No change to the view language that saved views or community apps depend on

## Considered Options

* The answer card inside her card, by a runtime command; series read from the `group` role
* A preview of a proposed view (`desk.universal.preview`) for every answer
* A card on her HUD over other apps (ADR 0604)
* A new `series` role or option in the universal view spec

## Decision Outcome

Chosen option: "the answer card inside her card, by a runtime command; series read from the `group`
role", because it shows the answer where she speaks, leaves the views' language as it is, and needs
neither the HUD (lane A's runtime) nor a preview's three buttons.

* `desk.eris.card` `{ title?, text?, table?, chart?, seconds? }` shows one card after her words: a
  title of 80 characters, Markdown text of 2,000, a table of 1 to 8 columns and up to 20 rows, and a
  chart of 1 to 200 entries `{ title?, start?, group?, value }` (`bar`, `line` or `sparkline`, with a
  `unit`). It stays 30 seconds (5 to 300), held while the pointer is over it or the focus inside;
  Close, Escape and a newer card take it away; a new turn leaves it, so "keep that" can follow. It
  only reads, and falls under `desk.eris.*`, which Eris runs without a scope prompt (ADR 0296).
* `desk.eris.card.keep` `{ title? }` keeps the last card shown in the last 10 minutes: `view.save`
  writes `~/.desk/views/eris.<slug>.yaml` (a free id, as proposed views are named), a universal view
  for one part (text: `text`; table: `list` with a field per column; chart: `chart` over inline data)
  or a page with a section per part, with provenance `eris`. `desk.universal.open` shows it with a
  notice whose Undo is `desk.eris.card.remove`, which removes only views kept this session. The card
  carries a hint line, not a Keep button.
* The card follows the one sharing rule (ADR 0632): while `showsOverApps` is false (the screen is
  shared or recorded, unless `desk.eris.attention.while-sharing` keeps her surfaces), a card is not
  shown and `desk.eris.card` answers `shown: false`, so she says the answer instead; a card showing
  goes when sharing starts and does not come back by itself. The last card can still be kept.
* A chart whose valued rows name two or more groups, each row with an x of its own (a start, else a
  title), draws a series per group over the x positions, in first-seen or time order: grouped bars or
  a line per series, at most five, in `--desk-chart-1` to `--desk-chart-5`, with a legend that counts
  the rest. Rows named only by their group stay one series, as before.
* The item view's `chart` draws through `<desk-universal-view>`: a metric item's points are a series
  of their own, other items are counted per `groupBy` value (else per kind).

### Consequences

* Good, because an answer can be read and compared, and the person decides what stays.
* Good, because both view engines draw the same chart and saved views read the same.
* Bad, because the card shows on the desk only: while the person works in another app it waits there
  for its time. A card on the HUD is a follow-up once the HUD's runtime takes one.
* Bad, because a view that maps `group` for another reason now draws its values as series.

### Confirmation

`packages/ui/src/universal/series.test.ts` and `packages/ui/src/elements/universal-chart.test.ts`
hold the series rule and the tokens; `apps/views/tests/chart.test.ts` the item view's chart;
`packages/runtime/src/eris-card/card.test.ts` and `keep.test.ts` the card, its time and what is kept
(checked against the spec's schema); `packages/runtime/e2e/eris-card.spec.ts` the card in the desk.

## Pros and Cons of the Options

### A preview of a proposed view for every answer

* Good, because it exists and saves on Apply.
* Bad, because it covers the desk and asks for a choice where none is needed.

### A card on her HUD over other apps

* Good, because the person sees it while they work elsewhere.
* Bad, because the HUD's runtime belongs to another lane of the same epic, and its window is small.

### A new `series` role or option in the universal view spec

* Good, because it says the intent outright.
* Bad, because it changes the view language for what the `group` role already says.

Amended by ADR 0875: the card shows in her answer place under her seat, as parts, among her last
eight answers; `desk.eris.card.keep` keeps the answer on screen, else the last card.

Amended by ADR 0887: the chart has a value axis, and its x positions say their values and are picked.
