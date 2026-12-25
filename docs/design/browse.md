# Finding a thing, and what was done with it

Where a thing stands and what is under it, one of many by its name or by pages; then who it was, what they
did and how far a piece of work is. They are the design system's (`packages/ui/src/browse.css`,
`record.css`), so a page that links `/_desk/base.css` has them and every theme, design system, scheme and
contrast setting reaches them. ADR 0957 says why.

[The design system](../design-system.md) holds here too: its colour roles, text sizes, icons and words. The
places of an app itself are its sidebar's, and how a page is laid out is in [the page guide](pages.md).

## Which part

| To | Part | Instead of it, when |
| --- | --- | --- |
| Say where a thing stands, three levels down or more | `.desk-crumbs` | there are two levels: a button that goes back, with the name of the place |
| Show what is under what | `.desk-tree` with `treeKeys` | nothing is under anything: `.desk-row`, `.desk-list` |
| Go through a long list one comes back to | `.desk-pages` | one reads on and on: more comes as the end is near |
| Find one of many by its name | `.desk-finder` | there are a dozen: `combobox` ([the form guide](forms.md)), a menu |
| Say who it was | `.desk-avatar` | it is an app: its mark, `appMark`; a service: its logo |
| Tell what was done, and when | `.desk-timeline` | the rows are compared or sorted: `.desk-table` |
| Say how far one piece of work is | `.desk-stages` | it has no stages of its own: `.desk-progress`; it is one of the desk's tasks: the task panel |

## Rules

1. **The way ends where the person is.** Every step before the last goes there; the last is the place and
   goes nowhere. Where the title of the place stands right under it, the way ends at what is over it.
2. **A tree answers to the arrows** as a system's own does, and a letter goes to the next row that begins
   with it: `treeKeys`. What a row holds is counted at its end, not said in its name.
3. **Pages say which one shows.** The first, the last and its neighbours are there, and "…" for the rest.
   A list that fits on one page has none.
4. **A finder keeps the typing.** The focus stays in the field, one row is always lit, the first until the
   arrows move it, and Enter takes the lit one. It opens and closes at once, without a movement. What else
   the keys do is at its foot.
5. **A person is round; an agent, a program and a group have corners.** Without a picture it is one or two
   letters on a quiet surface, never a colour picked by chance. The agents of endue have faces and are
   round, as in the left bar. While one works its star is at the corner, and there is no other dot.
6. **A history is sentences with a subject:** "Mina edited the summary", not "Edit". The mark at the start
   says how it went, or whose it is where that tells more: a face, an app's picture. What failed has the
   alert and is red, and nothing else is. The time is at the end, with the day when that is not today.
7. **Three to five stages, each named by what is done in it.** One that is behind has a check, the one it
   is at a thick edge. When one fails it says so in red, and why is under the stages in an error panel.

## Markup

The way is an `<ol>` in a `<nav>` that has a name, for a reader hears more than one on a page.

```html
<nav aria-label="Folder">
  <ol class="desk-crumbs">
    <li><button class="desk-crumb" type="button">Home</button></li>
    <li><button class="desk-crumb" type="button">Projects</button></li>
    <li><span class="desk-crumb" aria-current="page">Desk</span></li>
  </ol>
</nav>
```

A tree is one row under another, however deep: the page draws the rows that are open, and only those in
sight when there are thousands. `--desk-depth` is 0 at the top, and `aria-level` one more. A row that opens
has `aria-expanded`, and `aria-busy="true"` while what is under it is read; the twisty is there in every
row, so the names of a level stand in one line. A word about a row stands at its end, and it and the name
share the row: neither is cut while the other has room to spare. `.is-dense` is for a tree that is read like
a text. With columns, a row is a grid of the page's and its first cell is a `.desk-tree-cell`.

```html
<div class="desk-tree" role="tree" aria-label="Files">
  <div class="desk-tree-row" role="treeitem" aria-level="1" aria-expanded="true" style="--desk-depth: 0">
    <span class="desk-tree-twisty"></span>
    <desk-icon name="folder" size="16"></desk-icon>
    <span class="desk-tree-name">packages</span>
    <span class="desk-tree-meta">2</span>
  </div>
  <div class="desk-tree-row" role="treeitem" aria-level="2" aria-selected="true" style="--desk-depth: 1">
    <span class="desk-tree-twisty"></span>
    <desk-icon name="file" size="16"></desk-icon>
    <span class="desk-tree-name">browse.css</span>
  </div>
</div>
<div class="desk-tree is-dense" role="tree" aria-label="Sizes">
  <div class="desk-tree-row" role="treeitem" aria-level="1" style="display: grid; grid-template-columns: 1fr 9ch">
    <span class="desk-tree-cell"><span class="desk-tree-twisty"></span><span class="desk-tree-name">notes.md</span></span>
    <span>4 KB</span>
  </div>
</div>
```

Pages are numbers where it is known how many there are. Where it is not, two icon buttons have between them
which rows show.

```html
<nav class="desk-pages" aria-label="Pages">
  <button class="desk-icon-btn" type="button" aria-label="Previous page"><desk-icon name="chevron-left" size="16"></desk-icon></button>
  <button class="desk-page" type="button">1</button>
  <button class="desk-page" type="button" aria-current="page">2</button>
  <button class="desk-page" type="button">3</button>
  <span class="desk-pages-gap">…</span>
  <button class="desk-page" type="button">24</button>
  <button class="desk-icon-btn" type="button" aria-label="Next page"><desk-icon name="chevron-right" size="16"></desk-icon></button>
</nav>
<nav class="desk-pages" aria-label="Rows">
  <button class="desk-icon-btn" type="button" aria-label="Previous rows" disabled><desk-icon name="chevron-left" size="16"></desk-icon></button>
  <span class="desk-pages-at">1–100</span>
  <button class="desk-icon-btn" type="button" aria-label="Next rows"><desk-icon name="chevron-right" size="16"></desk-icon></button>
</nav>
```

A finder is a `<dialog>` that is opened with `showModal()`, or a box in an overlay of its own. The field is
a combobox that names the lit row (`aria-activedescendant`). A row begins with what it is, an app's mark or
an icon; an answer to a question needs none. What stands at the end of the foot (`.is-end`) leads on.

```html
<dialog class="desk-finder" aria-label="Commands">
  <div class="desk-finder-field">
    <desk-icon name="search" size="16"></desk-icon>
    <input class="desk-finder-input" role="combobox" aria-label="Search" aria-expanded="true" aria-controls="found" aria-activedescendant="found-0" />
  </div>
  <div class="desk-finder-list" id="found" role="listbox" aria-label="Commands">
    <div role="group" aria-label="Notes">
      <div class="desk-finder-group" aria-hidden="true">Notes</div>
      <div class="desk-finder-row" id="found-0" role="option" aria-selected="true">
        <span class="desk-finder-mark"><desk-icon name="note" size="16"></desk-icon></span>
        <span class="desk-finder-name">New note</span>
        <span class="desk-finder-note">Notes</span>
        <span class="desk-finder-keys"><kbd class="desk-kbd">⌘</kbd><kbd class="desk-kbd">N</kbd></span>
      </div>
    </div>
  </div>
  <p class="desk-finder-none" hidden>Nothing matches.</p>
  <div class="desk-finder-foot">
    <span><kbd class="desk-kbd">↵</kbd>Run</span>
    <span><kbd class="desk-kbd">Esc</kbd>Close</span>
    <button class="desk-btn desk-btn-quiet is-xs is-end" type="button">Manage</button>
  </div>
</dialog>
```

An avatar holds a picture, letters (`initials`) or an icon. It is 32px; `is-xs` is 20, `is-sm` 24, `is-lg`
44. Beside a name it is `aria-hidden`; alone it has an `aria-label`. `is-eris` is hers alone.

```html
<span class="desk-avatar" role="img" aria-label="Mina Park">MP</span>
<span class="desk-avatar is-agent is-lg" role="img" aria-label="Scout, working">
  <desk-icon name="search" size="20"></desk-icon><span class="desk-star is-small"></span>
</span>
<span class="desk-avatar is-agent is-eris is-sm" role="img" aria-label="Eris">E</span>
<span class="desk-avatars">
  <span class="desk-avatar is-xs" role="img" aria-label="Mina">M</span>
  <span class="desk-avatar is-xs" role="img" aria-label="Jun">J</span>
</span>
```

A history is an `<ol>`. A row that leads on has its sentence as a button.

```html
<ol class="desk-timeline">
  <li class="desk-timeline-row is-done">
    <span class="desk-timeline-mark"><desk-icon name="check" size="16"></desk-icon></span>
    <div class="desk-timeline-text">
      <button class="desk-timeline-open" type="button">Mina shared the report</button>
      <p class="desk-timeline-sub">With three people</p>
    </div>
    <time class="desk-timeline-time" datetime="2026-12-24T09:40">09:40</time>
  </li>
  <li class="desk-timeline-row is-failed">
    <span class="desk-timeline-mark"><desk-icon name="alert" size="16"></desk-icon></span>
    <div class="desk-timeline-text">Scout could not read the mail</div>
    <time class="desk-timeline-time" datetime="2026-12-23T18:05">Dec 23, 18:05</time>
  </li>
</ol>
```

Stages stand in a row, and one under another in a narrow window.

```html
<ol class="desk-stages" aria-label="Import">
  <li class="desk-stage is-done"><span class="desk-stage-mark"><desk-icon name="check" size="14"></desk-icon></span>Choose a file</li>
  <li class="desk-stage" aria-current="step"><span class="desk-stage-mark">2</span>Match the columns</li>
  <li class="desk-stage is-failed"><span class="desk-stage-mark"><desk-icon name="alert" size="14"></desk-icon></span>Import 240 rows</li>
</ol>
```

## Calls

Four functions of `@endue-ai/ui`. They draw nothing: the page keeps its own rows.

```js
import { initials, pageNumbers, timeOf, treeKeys } from "@endue-ai/ui";

// The arrows, Home, End, letters, Enter and Space, over whatever rows the tree holds now. A press on a
// row is the page's own `click`.
treeKeys(document.querySelector(".desk-tree"));

// [1, null, 6, 7, 8, null, 24]: `null` is the gap.
const pages = pageNumbers(7, 24);

// "MP", and for a Korean name of three syllables the given name.
const letters = initials("Mina Park");

// "09:40" today, "Dec 23, 18:05" before, in the language given.
const when = timeOf(event.at, Date.now(), language);
```

## Checks

- With the keys alone: Tab goes to one row of a tree and on, the arrows go through it, and a finder's lit
  row stays in sight as they move it.
- With a way of ten steps, a name of eighty letters and Korean: every step is in sight, and a name that is
  cut has its whole in a `title`.
- At 360px wide pages wrap, a history's time stays at its end, and stages stand one under another.
- Look at it in both schemes, in high contrast and in forced colours, where a chosen row, a lit row and the
  page that shows are still told apart.
- `pnpm exec vitest run packages/ui` (`browse.test.ts` and `record.test.ts` for the calls,
  `browse-guide.test.ts` holds the sheets and this page to each other) and `just test-e2e browse.spec.ts
  forced-colors.spec.ts` after a change to a part.
