# Desk design system

Desk keeps its design system in this repository. The shell and sandboxed app pages use the same
layers: **theme tokens → component tokens → components → app layout**. A theme replaces values in
the first layer; a design system decides the second, what each component is made of (ADR 0090). An
app needs neither separate light and dark CSS nor its own button styles.

The defaults are the endue design system of [endue.ai/design](https://endue.ai/design), the one every
endue product shares (ADR 0265): the themes Ink (light) and Stone (dark), its components and its rules.
Before a UI change, people read this page and agents follow `.claude/skills/design-ui/SKILL.md`.

## Principles

1. **The fill is ink, and there is one.** Only the main action is filled (`primary`, `<desk-button
   variant="primary">`, `.desk-btn-primary`), one per group: a form, a dialog, a card, a bar. The second
   action is the default (outline) button. A destructive action is `danger`; a toolbar's are `quiet`.
2. **Colour belongs to the star.** `--desk-star` marks an agent at work (`.desk-star`) and nothing else:
   not a button, text, surface, border or badge. Data keeps its colours (charts, a series, an agent's
   chosen colour, an app's mark: the tile behind its icon has the colour of the work it is for, and
   says which app it is and nothing else, ADR 0944); the brand does not decorate.
   Where Eris is at work is hers to mark too: a window
   glows in it around its frame only while she uses it, her errand's thread and its answer run in
   it, and her ring turns in it while she reads a line (ADR 0271, ADR 0275). A trail runs in it when
   a line or a step of work is handed to an agent; a window the person puts away or brings back runs
   a muted one, since nobody is at work (ADR 0408). A trail never moves on its own: it runs once,
   because of an act of the person or a step of an agent, and nothing loops or idles. In the card of
   her turn the star marks only the rows of components at work and the working line under them,
   which shows only while the turn runs; a done row has a check, one that needs the person a warning
   dot after its words, one that failed its words in danger text (ADR 0409; working line 2026-12-06,
   #1010). The one other colour is endue's own: the hand-written word of a product's name ("endue
   ID", "endue AI") is drawn in `--desk-product-mark`, as endue.ai draws it (ADR 0778; see Product
   names below).
3. **Status is a sentence.** Say who is doing what ("Eris is reading the file."); a badge or dot comes
   after the words, never alone. A coloured surface only for a warning, a failure or what needs the
   person (`data-tone` `warning`, `danger` or `attention` on a callout, a badge or an error panel).
   The words on it stay in `text`: the icon, the edge and the light surface carry the colour.
4. **Selection is a surface, never a fill.** The chosen row, tab, chip or menu item takes `hover`
   (`primarySoft` is the same surface) or the raised segment; never `primary`.
5. **Only floating things get a surface.** Menus, popovers, dialogs, toasts and tooltips have a border
   and a shadow; a card is a 1px border without one. Lists and sections are divided by space and
   hairlines (`.desk-list-row`), not a card per row. In an answer (Eris's, or a page's own) what
   belongs together shares a well instead: `muted` with the card's corners and no edge (`.desk-well`,
   ADR 0894; Answers below).

**Screen check**, for every screen in both schemes: one filled button per group; the star is the only
coloured mark, beside a product name's hand-written word and the marks of apps;
every status is a sentence; selection is the hover surface; lists are hairline rows;
only the star moves on its own (a spinner or skeleton while data loads; a waiting permission question's
edge turns in Eris's colours, ADR 0942); links are underlined; every
value is a token (`node scripts/ui-lint.mjs`), every control a component (`node scripts/ds-lint.mjs`);
text reaches 4.5:1 and borders, rings, icons and the star 3:1; the page holds at 360px wide.

**Writing.** Short sentences. Sentence case ("Save changes"). A button is a verb that says what the press
does ("Save", "Reconnect"); a confirmation names the action, never "OK" or "Confirm". An error says
what went wrong and how to fix it, in one or two sentences; an apology alone is not an error. A
placeholder is an example, never the label. The name is always lowercase "endue".

## Sources and loading

| Layer | Source | Use |
| --- | --- | --- |
| Semantic colors and scale | `packages/ui/src/tokens.ts` | DOM-free `tokens`, `colors`, `scale`, `cssVariables` |
| Generated defaults | `packages/ui/src/tokens.css` | Shell import and `/_desk/tokens.css` in app pages |
| A page's own rules, the kit | `packages/ui/src/base.css`, `components.css` | `/_desk/base.css`, after the default tokens; the shell imports `components.css` alone |
| Page patterns | `packages/ui/src/patterns.css` | Joined to `/_desk/base.css` after the kit (`src/sheets.ts`) |
| Pages a person works in, code, errors | `packages/ui/src/nav.css`, `data.css`, `errors.css` | Joined after the patterns; the shell imports `data.css` too (ADR 0943; [design/pages.md](design/pages.md), [design/errors.md](design/errors.md)) |
| Controls and forms | `packages/ui/src/controls.css`, `form.css` | Joined after the errors; the shell imports the same files (ADR 0955; [design/forms.md](design/forms.md)) |
| Dialogs, sheets, banners, toasts | `packages/ui/src/overlays.css` | Joined after the forms; the shell imports the same file (ADR 0956; [design/overlays.md](design/overlays.md)) |
| Ways, trees, pages, finders, avatars, histories, stages | `packages/ui/src/browse.css`, `record.css` | Joined after the overlays; the shell imports the same files (ADR 0957; [design/browse.md](design/browse.md)) |
| Who uses a page together | `packages/ui/src/together.css` | Joined after the histories (ADR 0964; [design/together.md](design/together.md)) |
| App marks | `packages/ui/src/marks.css` | Joined after the patterns; the shell draws every app's mark with the same file (ADR 0944; [design/app-marks.md](design/app-marks.md)) |
| Answers | `packages/ui/src/answer.css`, `answer-figures.css`, `answer-controls.css` | Joined after the patterns; the shell draws Eris's answers with the same files (ADR 0895) |
| Forced colours | `packages/ui/src/forced-colors.css` | Joined last, so it wins over the kit and the patterns |
| Interactive elements | `packages/ui/src/elements/` | `@endue-ai/ui` via `/_desk/ui.js` in a frame |
| Default theme | `apps/theme/app.json` | Light, dark and high-contrast color contributions |
| Published values | `docs/reference/endue-design/tokens.json` | A copy of endue.ai/design's tokens; `apps/theme/tests/design-source.test.ts` holds the endue theme to it |

Run `just build-ui` after changing token values. It builds the served assets and refreshes the
committed default sheet; a unit test rejects drift. The runtime applies the resolved theme as inline
custom properties to the shell and each frame, overriding the sheet. The SDK also exposes `ctx.theme`
and its changes. No app needs to copy literal colors into its stylesheet.

```html
<link rel="stylesheet" href="/_desk/tokens.css" />
<link rel="stylesheet" href="/_desk/base.css" />
<script type="importmap">
  { "imports": { "@endue-ai/ui": "/_desk/ui.js" } }
</script>
<script type="module">import "@endue-ai/ui";</script>
<header class="desk-bar">
  <h1 class="desk-bar-title">Documents</h1>
  <span class="desk-bar-spacer"></span>
  <desk-button variant="primary">Open</desk-button>
</header>
<main class="desk-pane"></main>
```

`examples/app-hello-ui` is the minimal working example, `examples/app-hello-answer` a page of the
answer parts; `apps/notes` shows a text editor using the same sheets. A standalone page can use the built `tokens.css`, `base.css` and `ui.js` from
`packages/ui/dist` with relative URLs. `ui.iife.js` is available for classic-script pages.

## Color roles

| Role | Custom properties | Use |
| --- | --- | --- |
| Surfaces | `background`, `card`, `muted`, `popover`, `hover` | Page, panel, sunken area, overlay, hovered row |
| Text | `text`, `text-muted` | Body and secondary text on neutral surfaces |
| Main action | `primary`, `primary-foreground`, `primary-hover` | The ink fill (paper in Stone), its ink, hover fill |
| Brand on neutral surfaces | `primary-text`, `primary-subtle`, `primary-soft`, `primary-border` | Link text, the sunken, selected and border surfaces |
| Agent at work | `star` | The star (`.desk-star`), the glow of a window Eris uses, her errand's thread and answer, and her ring while she reads (ADR 0271, ADR 0275); 3:1 on every surface |
| endue's products | `product-mark` | The hand-written word of a product's name ("endue ID"), lavender in Stone and a step deeper in Ink, as endue.ai draws it (ADR 0778); 3:1 on the background, card and popover; nothing else |
| Status | `success`, `warning`, `danger`, `info` | Each has `-foreground`, `-text`, `-soft`, `-border` companions |
| Needs the person | `status-attention`, `status-attention-soft`, `status-attention-text` | A dot or border, its soft surface and its text, for work that waits on the person; a status of its own, never a failure (`danger`) |
| Structure | `border`, `input`, `ring` | Dividers, control borders, keyboard focus |
| Floating layers | `tooltip`, `tooltip-text`, `scrim`, `shadow-sm`, `shadow-md`, `shadow-lg` | Overlays and their text |
| Apps | `app-slate`, `app-blue`, `app-teal`, `app-green`, `app-amber`, `app-coral`, `app-pink`, `app-indigo`, `app-glyph`, `app-edge` | The tile of an app's mark by the work the app is for, the icon on it and its edge (ADR 0944); nothing else |
| Categories | `chart-1` through `chart-10` | Assign a stable color per subject, in order; areas and bars, not thin lines in light (chart-2 and chart-3 stand under 3:1 on white) |
| Code | `code-surface`, `code-comment`, `code-punctuation`, `code-keyword`, `code-string`, `code-number`, `code-function`, `code-tag`, `code-property` | A code block's tint and its tokens' colours, 4.5:1 on the tint |

Every name above has the prefix `--desk-`. Put `*-foreground` text on the corresponding solid fill;
use `*-text` on neutral surfaces. Do not use a fill token as link text or as the focus ring. Links are
told apart by their underline (base.css draws it), not by colour; text is never faded with `opacity`
(use `text-muted`); a control's edge is `input`, a divider's `border`. The default
theme tests check text at 4.5:1, controls at 3:1, and key text at 7:1 in high contrast. Theme authors
must check their own pairs in both schemes. Status needs a label or icon as well as color.

**Forced colours** (Windows contrast themes) are the person's own few colours, not a theme's high
contrast: the browser drops every shadow and replaces every colour of ours. `forced-colors.css` draws
again, in system colours, what the kit classes show only with those. The chosen chip or tab, a pressed
or open icon button, the active row and the key to press now get a 2px `Highlight` edge, a chip its own
edge, and a dot, the star, a skeleton and a progress bar something to see. The edge is never a fill,
which would hide the words on it, and choosing a control moves nothing. The focus ring stays apart from
the choice; a row with the focus shows the ring. Page CSS that gives a kit control its own border, or
marks a choice of its own with a shadow or a colour, needs the same in `@media (forced-colors: active)`.

## Shared scale

- Type: `--desk-font-sans`, `--desk-font-mono`; sizes `--desk-text-2xs` through `--desk-text-4xl`.
  Use `text-sm` (14px) for UI, `text-xs` (12px) for secondary text, `text-base` (16px) for documents;
  11px only for count badges, rail labels and axes (Text and icons).
  `--desk-text-brief` (32px) is the briefing title: `.desk-brief` sets it at weight 700, for the one
  sentence in which an agent sums things up, such as the first line of the daily page, and nothing
  else.
- Spacing: `--desk-space-1`, `2`, `3`, `4`, `5`, `6`, `8`, `10`, `12`, `16`, on a 4px grid.
- Control heights: `--desk-control-xs` (28px), `sm` (32px), `md` (40px), `lg` (48px).
- Radius: `--desk-radius-sm` (tags, keycaps, menu items), `md` (buttons, fields, menus, tooltips), `lg`
  (cards, panels, dialogs), `xl` (16px: the composer, a person's own message and large panels), `full`
  (filter chips and status badges only: buttons are not pills).
- Elevation: none for cards (a 1px border); `shadow-sm` for the raised segment and a card on hover;
  `shadow-md` for menus, popovers and tooltips; `shadow-lg` for dialogs. Every window keeps
  `shadow-md`, in use or not: the window in use keeps its title in `text` while the others mute
  theirs to `text-muted`.
- Motion: `--desk-motion-fast`, `base`, `slow`, `theme`. The runtime sets all four to `0ms` under
  reduced motion, including when the user overrides the OS preference inside Desk.

- Tracking and easing: `--desk-tracking` (body letter spacing, `0em`) and `--desk-easing` (the curve the
  motion tokens move along).

The shell's existing unprefixed scale names alias these tokens. App frames use the prefixed names.
A theme app's type, shape and motion layers retune the scale through presets (below), so a page that
reads the tokens follows a theme's typeface, corners, density and motion without knowing it.

## Text and icons

Which size and which colour a piece of text takes, by what it is. A page reads the roles, never a size
worked out in its CSS.

| Text | Size | Weight | Colour |
| --- | --- | --- | --- |
| The briefing title (`.desk-brief`): the one sentence an agent sums up in | `text-brief` (32px) | 700 | `text` |
| A page header's title (`.desk-header-title`) | `text-lg` (18px) | 600 | `text` |
| UI text: names, titles, values, a row's first line, a button, a field | `text-sm` (14px) | 400 to 600 | `text` |
| A document's body (notes, a reader's page) | `text-base` (16px) | 400 | `text` |
| Secondary text: a row's second line, a hint, a time, a header's sentence | `text-xs` (12px) | 400 | `text-muted`, or a status's `*-text` for a status line (an error under a field) |
| A count badge, a rail label, a calendar or chart axis | `text-2xs` (11px) | 500 | `text-muted` or the badge's ink |

- Names, titles and values are `text`; `text-muted` is for secondary text only, never for what the
  person came to read.
- 11px is for the three places above and nothing else.
- A **dense view** is a table, the terminal or a code editor: it keeps its sizes (12px rows, the
  editor's own), and the chrome around it follows the roles. Mark it in its stylesheet with a
  `type: dense` comment: in the file's first comment for the whole file, else on the rule's line, the
  line before it or inside the rule. A picture of a page drawn smaller (a theme's card, a design
  system's specimen, a proposal's ghost window) carries `type: miniature` the same way and keeps its
  sizes too. A badge, a count, a rail label or an axis by another name carries `type: label`.
- Icons come from the set (below) at 12, 14, 16 or 20; the control sets the size.

`node scripts/type-lint.mjs` counts, per app (and `_runtime`, `_examples`), a text size derived in page
CSS (`calc(var(--desk-text-sm) - 1px)`), 11px outside a badge, a count, a rail or an axis, and 12px or
less on body text (a rule that sets it and leaves the colour the text's, not `text-muted` or a status's
`*-text`), outside a dense view.
`node scripts/icon-lint.mjs` counts every SVG a page or a script makes: an inline `<svg>` or one made
with `createElementNS`. A file's own drawing (a chart, a diagram, a logo as supplied) carries an
`icon: own` comment on its line or the line before, or in the file's first comment. Both run in
`just check` and every target, the shell's pages too, has none left: a finding fails. They are
ratchets still, so a target that has to step back for a while takes a baseline in
`scripts/type-lint-baseline/<target>.json` or `scripts/icon-lint-baseline/<target>.json`
(`--update` writes it, only ever lowered), and `--list` names each.

## Product names

endue's products are named as endue.ai names them: "endue", then the product's word (AI, Space, Live,
OS, ID) as a hand-written mark, Caveat Bold's outline tilted 4 degrees, in `--desk-product-mark`
(ADR 0778). `@endue-ai/ui` draws it, in the shell and on every page alike:

- `productText(text)` returns the words with every "endue ID", "endue AI", "endue Space", "endue Live"
  and "endue OS" in them drawn as the name, in one span; words without a name stay the string they
  were. Use it where the desk's own words reach the screen: a label, a button, a status line.
- `productName("id")` is one name. The word stays in the page out of sight, so the name is read aloud,
  found and copied as "endue ID"; the mark itself is hidden from assistive technology.
- What a person or an agent wrote stays as written, and so do words outside the page: a window's
  title, a notification, an `aria-label`, what Eris says aloud.
- On a fill (a primary or danger button) the mark takes the fill's ink, as the logo goes mono on a
  colour: the fill sets `--desk-product-ink` to its text colour.
- Only the five words have a mark; "endue" stays in the text's own type and colour.

## Icons

One set of line icons, endue.ai/design's: a 24 grid, a 2px stroke, round caps and joins, in the colour
of the text around them. `packages/ui/src/icons.ts` holds it as path data by name (`ICONS`). The shell
draws from it, the compositor strokes the same paths, and an app page draws one with
`<desk-icon name="folder"></desk-icon>`.

- The control sets the size: 12 in a badge, 14 in a small button or a callout, 16 in a button, a menu
  or a field (the default), 20 in a bar. `size` takes those four.
- An icon has no colour of its own. Beside body text it is `text`; a secondary control's is
  `text-muted`; a status icon takes the status's `*-text`. It is never painted with a fill colour.
- Beside its words an icon says nothing to assistive technology. Alone it carries a name: `label`
  on `<desk-icon>`, or the control's own `aria-label`.
- An app names the icon that stands for it in its manifest (`"icon": "folder"`, a name of the set).
  Where the desk names the app, the icon stands on a tile in the colour of the kind of work it tells: the
  app's mark, drawn by `appMark` and never by a page's own CSS. An app that names no icon shows its letters
  there, and the box on the canvas map. [design/app-marks.md](design/app-marks.md) has which icon has which
  colour, the sizes, the badges and where a mark goes.
- A missing icon is added to the set, to the same grid and stroke. A page never draws its own, mixes
  in another set or uses an emoji for one. A service's logo, as supplied, and a drawing of the
  page's own content are not icons of the set.

## Material, backdrop, terminal and paper

- Material, per scheme: `--desk-surface-opacity` (`1`), `--desk-blur` (`0px`), `--desk-noise` (`0`) and
  `--desk-border-width` (`1px`). A translucent theme also sets `--desk-surface` (the card mixed with
  transparency) and `--desk-surface-filter` (a blur); the shell's windows read
  `var(--desk-surface, var(--desk-card))`. The compositor cannot blur the windows under a window, so the
  runtime draws every window opaque: a see-through surface or card becomes its colour over
  `--desk-background`, and the blur goes (ADR 0184). `base.css` lays the grain (`--desk-noise`) over
  every page.
- Backdrop: `--desk-backdrop` (a background image: `none`, a gradient or a theme image's `url()`),
  `--desk-backdrop-size` and `--desk-backdrop-repeat`, drawn by the shell behind its windows.
- Terminal: `--desk-ansi-0` through `--desk-ansi-15`, black to bright white, per scheme.
- Paper, per scheme: `--desk-paper`, `--desk-paper-text`, `--desk-paper-text-muted` and
  `--desk-paper-border`, the page a person's document sits on (documents, slides, sheets and the
  reader). It is Ink, endue.ai/design's light theme, in every scheme and every theme that leaves it out,
  so a document stays paper when the desk turns dark; a theme's `paper` layer gives its own, and the
  gate holds its text and muted text at 4.5:1 on it. `.desk-paper` draws a page on it, and inside it
  `text`, `text-muted` and `border` read the paper's, so the kit's parts on a page read right. Notes and
  code editors follow the theme instead.

At their defaults these tokens change nothing on screen.

## Choosing a theme

A theme is an app of kind `theme` (`specs/app/v0/README.md`, ADR 0056, ADR 0057): seven layers of
values (paper among them, ADR 0789) and its font and image files, no code. The setting
`desk.theme.active` names the one in force (empty for the endue theme); installing a theme does not
apply it. The theme studio, a system window of the shell (`desk.theme.studio`, or the palette button
at the top right), lists the endue theme and every installed theme as cards drawn with their own
tokens; focusing one previews it on the whole desk, Enter or a click applies it, and Escape puts back
what was in force. "Tune a copy" (or
`desk.theme.edit`) docks the studio to the right and opens its editor on a copy of the selected theme:
every layer has its controls (Paper shows a page in the paper the desk draws now, its text and muted
text on it, a colour for each of the scheme's `paper` values and "Use Ink's paper", which takes the
layer out; the attention status sits with the other statuses), the whole desk shows the draft as it
changes, the gate's fixes are listed under the palette, and Save keeps it as the person's own theme
(`local.<name>`, through `theme.save`, files the copy started with carried over by `copyFrom`).
Import takes a `.desk-theme` file (or one dropped on the studio) and previews it; Export writes the selected theme as one. Describe (or
`desk.theme.describe` with `{ "text": "<sentence>" }`, which Eris runs when she is asked to change the
desk's look, not the look of an app or page the person builds; "Send to Eris instead" hands a misfire
back to her conversation) sends one sentence to the brain through `brain.ask` with the `propose_theme` tool (ADR 0059): the
prompt holds the rules (the colour roles, the attention status and the paper layer with its pairs
`paperText/paper` and `paperTextMuted/paper`, the contrast pairs and the ranges below), the theme block's
schema, the values in force and the sentence, never files or the screen. The proposal is cleaned,
previewed on the whole desk through the gate with its fixes listed, and then applied (saved as a
`local.` theme whose `origin.prompt` holds the sentences), refined with another sentence over it, tuned in
the editor or discarded. Offline or out of credits Describe says so and Generate is off; the gallery
and the editor keep working. The commands `desk.theme.use`
(with `{ "id": "<theme app>" }`) and `desk.theme.default` change it too, a profile or `init.yaml`
can carry it, and the choice comes back with the session. The runtime resolves the tokens in this order: the built-in tokens, the policy apps'
`contributes.themes` for the scheme (and their high-contrast layers), the active theme for the scheme,
then high contrast and reduced motion.

`@endue-ai/ui/theme` compiles a theme block (`compileTheme`) and gates it (`gate`): every pair above
must reach 4.5:1 for text and 3:1 for borders and fills (7:1 and 4.5:1 under high contrast), and a
failing foreground moves only its OKLCH lightness, as little as reaches the ratio. Without a variant for
the scheme a theme keeps its shared layers over the desk's palette; without a `contrast` palette its high
contrast is derived from its own colours. The presets:

| Layer | Preset | Tokens |
| --- | --- | --- |
| `shape.radius` | none, subtle, soft (today), round | `radius-sm/md/lg/xl`: 0, 2/4/6/8, 4/8/12/16, 6/12/18/24 px |
| `shape.density` | compact, comfortable (today), spacious | `control-xs` to `lg`: 24–44, 28–48, 32–52 px |
| `motion.personality` | snappy, smooth (today), calm | `motion-fast` 100, 150, 220 ms and the rest in step |
| `type.scale` | 0.85 to 1.25 | every `text-*`, rounded to whole px |
| `material.shadow` | none, soft (the scheme's), strong | `shadow-sm/md/lg` |

The runtime loads a theme's fonts as `FontFace` in the shell, and the SDK does in every frame; the
`desk:theme` message and `ctx.theme` carry them as `fonts`.

## Contributing tokens

A policy app's `contributes.themes` entries always layer under the active theme: the shell's own
tokens come this way. Use them for tokens an app adds, not for a theme people choose. Tokens are camelCase in manifests:
`primaryForeground` becomes `--desk-primary-foreground`, `space3` becomes `--desk-space-3`.
Unsplit numeric names such as `--desk-space3` remain aliases for existing custom-token consumers.
Themes for the current scheme layer in contribution order; high-contrast entries layer last when
high contrast is active. A later theme may override one role or the full color set. No new settings
format, custom CSS injection or app permission is needed.

```json
{
  "id": "example.paper.dark",
  "name": "Paper dark",
  "scheme": "dark",
  "tokens": {
    "background": "#171b20",
    "card": "#202830",
    "primary": "#b9dbff",
    "primaryForeground": "#132b40",
    "primaryHover": "#d5eaff",
    "primaryText": "#b9dbff",
    "ring": "#b9dbff"
  }
}
```

For a complete replacement provide the `colors` keys for both schemes and test their contrast pairs.
Custom tokens are permitted. Removing a theme removes its custom variables rather than leaving stale
values. `desk.theme.light`, `.dark`, `.contrast` and `.motion` exercise the standard preferences.

`--desk-accent` remains supported as the legacy brand fill. A contribution containing only `accent`
updates the primary fill, hover, text and ring, with the old background as the fill's ink; explicit
semantic roles in that contribution take precedence. A contribution with `primary` updates the legacy
`accent` value unless it provides both. New code should use the semantic roles. Desk's legacy accent
means the brand fill, while the web product's accent means a hover surface: do not interchange them.

## Theme conformance

A theme is the design system's values, so every UI reads colour, font family, text size, corner radius
and duration from `--desk-*` tokens only: the shell, `@endue-ai/ui`, the examples and every app page,
in stylesheets, `<style>` blocks, `style=""` attributes and the strings scripts paint with (canvas too;
read a token with `getComputedStyle(document.documentElement).getPropertyValue("--desk-chart-1")`).
Derived values stay token-based: `color-mix(in srgb, var(--desk-text) 8%, transparent)`,
`calc(var(--desk-radius-md) - 2px)`; a text size is a role, never derived (Text and icons). A file's
own colours (a document's text, a highlight, an image's checkerboard) are not the theme's: mark them
with a `theme: content` comment on the line, or on the line that opens the rule.

The engine's own parts follow the theme too: `/_desk/tokens.css`, which every page links, sets
`color-scheme` from the theme's `data-scheme`, thin scrollbars with a `--desk-input` thumb on a clear
track, and `accent-color` from `--desk-check-accent`, each under `:where()` so a page's own rule wins
(`packages/ui/src/native-css.ts`). A page leaves `color-scheme` to it (or sets one only under the
`[data-scheme]` that names it), and a `scrollbar-color` of its own keeps a clear or surface track;
a box that draws its own bars with `::-webkit-scrollbar` sets `scrollbar-color: auto` and a
`theme: content` mark. The lint's `scheme` rule holds this, and a page without the sheet.

`node scripts/ui-lint.mjs` checks this in `just check` as a ratchet. `scripts/ui-lint-baseline/<target>.json`
holds the literals an app (or `_runtime`, `_ui`, `_examples`) may still have; more fail, fewer are
reported until `node scripts/ui-lint.mjs --update` lowers the baseline (or deletes it at zero). `--list` names each
literal. An app with no baseline keeps a `tests/theme.test.ts` that expects `lintApp("<folder>")` to
be empty. The design behind it is `docs/ko/theme-requirements.md` (TP) and ADR 0056.

## Design systems and components

A design system is an app of kind `design-system` (`specs/app/v0/design-system.schema.json`,
ADR 0090): for each component of the catalogue (`@endue-ai/ui/design`), named options, no values and no
code. `desk.design.active` names the one in force (empty for the endue design system, endue.ai/design's
look); a theme and a design system are chosen apart and go together in any combination.

| Component | Options (the endue design system's first) |
| --- | --- |
| `button` | `shape` md, `size` sm, `weight` medium, `case` none, `padding` normal, `primary` solid / soft / outline, `secondary` outline / soft / ghost, `elevation` none |
| `iconButton`, `field`, `check`, `tabs` | shape and size; `style` ghost / soft / outline, outline / filled / underline, segment / boxed / pill / underline; `focus` ring / border; `accent` primary / text |
| `card`, `row`, `menu`, `dialog`, `toast` | shape (card lg), padding or size, elevation; `style`, `selection` fill / soft / bar, `border`, `scrim` blur / dim; dialog padding normal |
| `badge`, `tooltip`, `table`, `progress`, `focus` | shape, `style`, `case`; tooltip elevation md; `rows` lines / striped / plain, `header`; `thickness`; focus `width` and `offset` |

In the endue design system an outline button sits on a `border` hairline that turns into the hover
surface; a field is sunken (`background`) with an `input` border that focus turns into a 2px ring; tabs
are a segment, a `muted` track whose selected item is raised on `popover` with an `input` ring and
`shadow-sm` (the underline style is for tabs across the top of a page); a soft badge is `text-muted` on
`muted` without a border; a dialog sits on `card`.

`shape` names a theme's radius step (or none or full), `size` a control height step, `elevation` a
shadow step. `compileDesignSystem` turns a recipe into component tokens, `--desk-<component>-<part>`,
whose values are references to theme tokens (`--desk-button-radius: var(--desk-radius-full)`) or bounded
constants, with colour pairs only from those the theme gate checks: a design system cannot break
contrast. The runtime lays them over the theme's tokens; `tokens.css` carries the endue defaults.

Every control is a component, drawn one of three ways that read the same component tokens:

| Where | Components |
| --- | --- |
| App pages, elements | `<desk-button>` (variant `primary`, `danger` or `quiet`), `<desk-input>`, `<desk-list>`, `<desk-menu>`, `<desk-dialog>`, `<desk-toast>`, `<desk-table>`, `<desk-card>`, `<desk-progress>`, `<desk-icon>` |
| App pages, `base.css` kit | `.desk-btn` (+ `-primary`, `-danger`, `-quiet`; `.is-xs`, `.is-md`, `.is-lg`), `.desk-icon-btn`, `.desk-field`, `.desk-check` (a switch with `role="switch"`), `.desk-tabs` / `.desk-tab`, `.desk-card`, `.desk-row`, `.desk-menu`, `.desk-dialog`, `.desk-scrim`, `.desk-badge`, `.desk-tooltip`, `.desk-table`, `.desk-progress` |
| The shell | The kit's classes, and in `shell/kit.css` its own `.btn` (+ `-primary`, `-outline`, `-danger`), `.icon-button`, `.input`, `.segmented` / `.segment`, `.menu-item`, `.badge`, `.tooltip`, `.scrim` |

Choose the semantic variant (the main action is primary, a destructive one danger, a toolbar's quiet);
leave its look to the design system. `node scripts/ds-lint.mjs` (in `just check`) counts native
`button`, `input`, `select` and `textarea` without a kit class per target, as a ratchet with baselines in
`scripts/ds-lint-baseline/`; `ds: own` marks a control that draws a file's own content.

The design system studio (`desk.design.studio`, or "Design systems" in the theme studio) lists the endue
design system, the built-in ones (`apps/design-*`), the person's own and installed ones as cards
drawn with their own component tokens: focus previews on the whole desk, Enter applies, Escape restores.
"Tune a copy" edits every component's options with the desk previewing them and saves `local.<name>`;
Describe sends one sentence to the brain (`propose_design_system`); Import and Export move `.desk-design`
files; the Market tab lists the design systems of the markets `desk.design.markets` names (by default
`market/design-systems`), after `desk.theme.markets`. They travel
through the theme pipeline: `theme.save`, `theme.import`, `theme.export`, `theme.remove` and
`theme.market.*` take kind `design-system` (ADR 0091). Eris and other agents use the same commands as
tools (ADR 0088): `desk.design.list`, `.get`, `.use`, `.default`, `.set` (`{ "components": { … } }`,
which copies a design system that is not the person's), `.export` and `.import`; a sentence to Eris that
names the desk's design system opens Describe with it.

## Answers

A page that answers at a glance (a number, a few options, a chart, a slider whose numbers follow it) is
drawn with the answer parts: `.desk-answer` around them, `.desk-lead` for the sentence, `.desk-numbers`,
`.desk-options`, `.desk-figure`, `.desk-control` and the others. Eris's answers are drawn with the same
classes, and so are the apps she makes, so a page beside her answer is one family with it.
[design/answers.md](design/answers.md) has the rules, which part shows what, and each part's markup to
copy. Use them for what a person reads in seconds; the patterns below are for a page they work in.

## Page and feedback patterns

`packages/ui/src/patterns.css` (served in `/_desk/base.css`, after the kit) holds them, on theme tokens
alone. Use `.desk-bar`, `.desk-bar-title` and `.desk-bar-spacer` for a common toolbar; `.desk-header`
(`-text`, `-title`, `-desc`, `-actions`) for a page header, a title of a word or two and one sentence;
`.desk-pane` for a scrolling flex/grid pane and `.desk-details` for its details column. These classes
only arrange content; use semantic headings, labels and native landmarks for its meaning.

| Pattern | Classes | Use |
| --- | --- | --- |
| List | `.desk-list`, `-header`, `-count`, `-row`, `-lead`, `-text`, `-title`, `-desc`, `-meta` | Hairline rows in sections 32px apart; at most two actions a row, more in a menu |
| Callout | `.desk-callout` (`data-tone` info, success, warning, danger, attention), `-icon`, `-body`, `-title`, `-action` | A notice; a coloured surface only for warning, danger and attention; the body stays in the text colour |
| Sidebar | `.desk-columns` around `.desk-sidebar` and `.desk-pane`; `.desk-nav`, `.desk-nav-title`, `.desk-nav-item` (`aria-current="page"`), `.desk-nav-meta` | An app's places beside its pane, links or buttons; a strip over it when narrow |
| Stats | `.desk-stats`, `.desk-stat`, `-label`, `-value`, `-delta` (`data-tone`) | Two to five numbers over a page; an answer's numbers are `.desk-numbers` |
| Table | `.desk-table-wrap` around `.desk-table` (`.is-dense`), `.is-num`, `.desk-sort` in a header with `aria-sort` | Rows compared by column, the header in sight; a chosen row has `aria-selected="true"` |
| Badge and count | `.desk-badge` with `data-tone`, `.desk-count` (`data-tone` danger, attention) | A state after its words; how many, beside a name |
| Code | `.desk-code` on a `<pre>` (`.is-wrap`), or on a `<figure>` with `.desk-code-head` and `.desk-code-name` over it | Code, a command, what a program wrote; its words take the `code-*` tokens, never a chart's colours |
| App mark | `.desk-app-mark` (`data-hue`; `.is-xs`, `.is-sm`, `.is-md`, `.is-lg`, `.is-xl`), `.desk-app-badge` (`.is-danger`, `.is-attention`) | Which app it is, beside the app's name; `appMark(face, size)` draws it |
| Error | `.desk-error-panel` (`data-tone` warning, attention; `.is-compact`) with `.desk-error-icon`, `-title`, `-cause`, `-fix`, `-actions`, `-details`; `.desk-error-page`; `.desk-field-error` | What happened, why, what to do, the button that does it |
| Form | `.desk-form` (`.is-side`), `.desk-form-field`, `-row`, `-section`, `-title`, `-actions`; `.desk-label`, `.desk-hint`, `.desk-affix` | Fields one to a line, each with its name over it, or beside it where a window is short of height |
| Choice, switch, setting | `.desk-choice` around a `.desk-check`, `.desk-choices`; `.desk-setting`, `.desk-setting-text` | A check waits for its button, a switch acts now; a setting's name at the start, its control at the end |
| List, month, panel | `combobox`, `dateField`, `monthPicker` and `popover` of `@endue-ai/ui` | What is typed narrows a list; a day from a month; a few settings beside their button |
| Files | `.desk-drop` with `fileDrop`; `data-desk-drop` where a drag would land | Files dropped or chosen |
| Dialog | `confirmDialog`, `openDialog`, or a `<dialog class="desk-dialog">` (`.is-wide`) with `.desk-dialog-head`, `-title`, `-body`, `-foot` (`.is-start`) | Ask before what cannot be undone, or for a few things; the title says what and how many, the button has its verb |
| Sheet | `.desk-sheet` last in `.desk-columns`, with a dialog's parts | One thing of a list, beside it; in a narrow window in its place |
| Banner | `.desk-banner` (`data-tone` warning, danger), `.desk-banner-icon` | What holds for the whole page while it lasts, under its toolbar, one at a time |
| Toast | `toast(words, { tone, detail, action })` | What was just done, with "Undo"; a failure stays |
| Way to a place | `.desk-crumbs`, `.desk-crumb` in a `<nav>` | Three levels or more; the last is the place, and goes nowhere |
| Tree | `.desk-tree` (`.is-dense`), `.desk-tree-row`, `-twisty`, `-name`, `-meta`, `-cell`, with `treeKeys` | What is under what, one row under another; `--desk-depth` steps in, the arrows and letters go through it |
| Pages | `.desk-pages`, `.desk-page`, `.desk-pages-gap`, `.desk-pages-at`, with `pageNumbers` | A long list one comes back to: the first, the last and the neighbours of the one that shows |
| Finder | `.desk-finder` (on a `<dialog>` too), `-field`, `-input`, `-list`, `-group`, `-row`, `-mark`, `-name`, `-note`, `-keys`, `-none`, `-foot` | One of many by its name; the field keeps the focus, one row is lit, Enter takes it |
| Avatar | `.desk-avatar` (`.is-xs`, `.is-sm`, `.is-lg`, `.is-agent`, `.is-eris`), `.desk-avatars`, with `initials` | Who it was: a person round, an agent or a group with corners, on a quiet surface |
| History | `.desk-timeline`, `.desk-timeline-row` (`.is-done`, `.is-failed`), `-mark`, `-text`, `-open`, `-sub`, `-time`, with `timeOf` | Who did what and when, a sentence each |
| Stages | `.desk-stages`, `.desk-stage` (`.is-done`, `aria-current="step"`, `.is-failed`), `.desk-stage-mark` | How far a piece of work is, in three to five |
| Used together | `.desk-together`, `.desk-by`, `.desk-lit` (`.is-new`) | Who uses a page together, whose change a row was, and her gold over it for 1.4 seconds |
| Filter chips | `.desk-chips`, `.desk-chip` (`aria-pressed` or `aria-selected`) | One choice that narrows a list; to switch views use `.desk-tabs` |
| Keycap | `.desk-kbd` (`.is-hot` for the key to press now) | One key per cap, side by side for a combination |
| Status dot | `.desk-dot` (`data-tone` unread, success, warning, danger, info, attention) | A still state beside a word or under an `aria-label` |
| Star | `.desk-star` (`data-working="true"`, `.is-small`, `.is-large`), `.desk-star-label` | An agent at work, `role="img"` `aria-label="Working"`, with one line saying who does what |
| Loading | `.desk-skeleton`, `.desk-spinner` | Data loading: a skeleton where the shape is known, a spinner where it is not |
| Conversation | `.desk-thread`, `.desk-bubble`, `.desk-work`, `.desk-composer` | A conversation with an agent (ADR 0411): the person's bubbles at the right, the agent's prose, a turn's work that unfolds, and the field with Send |

```html
<header class="desk-header">
  <div class="desk-header-text">
    <h1 class="desk-header-title">Sources</h1>
    <p class="desk-header-desc">Files Eris may read for this project.</p>
  </div>
  <div class="desk-header-actions">
    <button class="desk-btn">Import</button>
    <button class="desk-btn desk-btn-primary">Add source</button>
  </div>
</header>
<span class="desk-star-label">
  <span class="desk-star" data-working="true" role="img" aria-label="Working"></span>
  <span><strong>Eris</strong> is reading the files.</span>
</span>
```

An empty state (`.desk-empty`, its title in `.desk-empty-title`) says what belongs here and provides the
next useful action, without a picture or a surface. `.desk-muted` is for secondary text, and `.sr-only`
supplies names without a visible label. [design/pages.md](design/pages.md) has the rules and the markup of
the sidebar, the stats, the table, the badges and code, [design/forms.md](design/forms.md) those of forms,
switches and what a field opens, [design/overlays.md](design/overlays.md) those of dialogs, sheets, banners
and toasts, [design/browse.md](design/browse.md) those of ways, trees, pages, finders, avatars, histories and
stages, [design/together.md](design/together.md) those of a page two people use, and
[design/app-marks.md](design/app-marks.md) those of an app's mark.

An error says what happened, why, and what to do, then has the button that does it; the code and the log
are behind Details. Keep relevant content visible after a recoverable failure, and give a new one
`role="alert"`. `showError(place, { title, error, retry })` of `@endue-ai/ui` draws it from a caught error, with
why and what to do in the desk's language (ADR 0932). [design/errors.md](design/errors.md) has which part to
use where, the words and the markup. `.desk-error`, a plain box for a sentence and a retry, is what older
pages have. The line at an app's foot that says how the last thing went is
`<div class="desk-status-line" role="status">`: `showStatus(line, said)` puts a sentence there, or a failure
as a panel in one line.

```html
<section class="desk-error-panel" role="alert">
  <desk-icon class="desk-error-icon" name="alert" size="20"></desk-icon>
  <h2 class="desk-error-title">The document could not be read</h2>
  <p class="desk-error-fix">Check that the file still exists, then try again.</p>
  <div class="desk-error-actions"><button class="desk-btn" id="retry">Try again</button></div>
</section>
<desk-progress label="Reading document" cancelable hidden></desk-progress>
```

Use the existing `<desk-progress>` for long work: unhide it when work starts; its default 300ms delay
avoids a flash for fast work. Set `value` and `max` when the total is known; omit `value` otherwise.
Listen to `desk-cancel` and abort the underlying operation. Hide it on success, cancellation or error;
replace a failure with an actionable error. Parsing must yield or run in a worker so progress and
cancellation stay responsive. Announce status with an appropriately scoped `role="status"`; avoid
re-announcing the entire page. Controls retain visible focus and work with keyboard input.

## Validation

Run `pnpm exec vitest run packages/ui packages/runtime/src/theme.test.ts apps/theme`, `just check`,
`just check-shell`, and `just test-e2e packages/runtime/e2e/design-system.spec.ts`. The browser test loads
Notes with the served shared sheets and checks live light/dark and reduced-motion changes inside its
sandbox. `forced-colors.spec.ts`, beside it, turns each kit state on in forced colours, in dark and
light, and compares pictures: the state shows and nothing moves. `answer-kit.spec.ts` draws the answers'
guide in a page and compares it with Eris's answers. Use `just test-e2e` only: on macOS it
runs the supported Linux container.
