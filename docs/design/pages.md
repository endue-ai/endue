# Pages a person works in

The parts of a page people stay on: a list of places beside it, a few numbers over it, a table they
sort and pick from, the small marks beside a name, and the code and commands on it. They are the design system's
(`packages/ui/src/nav.css`, `data.css`, with `patterns.css` for the header, the list, the callout and
the chips), so a page that links `/_desk/base.css` has them and every theme, design system, scheme and
contrast setting reaches them. ADR 0943 says why they are the kit's.

[The design system](../design-system.md) holds here too: its colour roles, text sizes, icons and words.
A page that is read in seconds and left uses [the answer parts](answers.md); a failure anywhere uses
[the error parts](errors.md).

## Which part

| To show | Part | Instead of it, when |
| --- | --- | --- |
| The places of an app, always in sight | `.desk-sidebar` with `.desk-nav` | two to four views of one thing: `.desk-tabs` |
| Two to five numbers over a page | `.desk-stats`, each a `.desk-stat` | the numbers are the answer: `.desk-numbers` |
| Rows to compare by column | `.desk-table` in a `.desk-table-wrap` | one or two facts a row: `.desk-list` |
| How many, beside a name | `.desk-count` | in a sidebar: `.desk-nav-meta` |
| A state, after the words it belongs to | `.desk-badge` with `data-tone` | a still state of a person or a service: `.desk-dot` |
| Code, a command, what a program wrote | `.desk-code` | it fills a pane of its own: the pane is its surface |

## Rules

1. **One of each.** One sidebar, one row of stats, one main table. A second row of stats is a table.
2. **A number has its unit and its time.** "128 GB", "in 7 days". The line under a stat says what it is
   compared with ("12% more than last week"), and has a colour only when the page knows the change is
   good or bad: more is not always better.
3. **Numbers stand at the end of their column** (`.is-num`), their name with them, so digits stand one
   under another. Words start at the start.
4. **The person is somewhere.** The place they are at has `aria-current="page"`; a chosen row has
   `aria-selected="true"`. Both take the hover surface, never the fill.
5. **A tone comes with a word.** `data-tone` is `success`, `info`, `warning`, `danger` or `attention`
   (it waits for the person). Only the last three colour a surface.
6. **Code has one look and one set of colours.** Its box is a tint and a hairline, at 12px. Its words, when
   they have a colour, take the code tokens by what they are (`--desk-code-keyword`, `--desk-code-string`,
   `--desk-code-number` …), never a chart's colours, which are drawn to be told apart as shapes. What the
   box needs of its page is only how tall it may grow (`max-height`).

## Markup

A sidebar beside its pane. Under 640px wide it is a strip over the pane that scrolls sideways. A place
with an address is a link; one that only changes the page is a `<button type="button">` with the same
class.

```html
<div class="desk-columns">
  <aside class="desk-sidebar">
    <nav class="desk-nav" aria-label="Views">
      <a class="desk-nav-item" href="#all" aria-current="page"><desk-icon name="inbox"></desk-icon>All<span class="desk-nav-meta">128</span></a>
      <a class="desk-nav-item" href="#shared"><desk-icon name="user"></desk-icon>Shared with me</a>
    </nav>
    <nav class="desk-nav" aria-labelledby="accounts-name">
      <h2 class="desk-nav-title" id="accounts-name">Accounts</h2>
      <button class="desk-nav-item" type="button"><desk-icon name="mail"></desk-icon>Work<span class="desk-nav-meta">Paused</span></button>
    </nav>
  </aside>
  <main class="desk-pane"></main>
</div>
```

```html
<dl class="desk-stats">
  <div class="desk-stat">
    <dt class="desk-stat-label">Requests</dt>
    <dd class="desk-stat-value">12,480</dd>
    <dd class="desk-stat-delta">12% more than last week</dd>
  </div>
  <div class="desk-stat">
    <dt class="desk-stat-label">Answer time</dt>
    <dd class="desk-stat-value">1.8<small>s</small></dd>
    <dd class="desk-stat-delta" data-tone="danger">0.6 s slower than last week</dd>
  </div>
</dl>
```

The table scrolls inside its wrap, its header in sight. A row's name is a `<th scope="row">`. A column to
sort by has its name in a button, and `aria-sort` on the header says which way. `.is-dense` is for more
rows than a person reads at once.

```html
<div class="desk-table-wrap">
  <table class="desk-table">
    <thead>
      <tr>
        <th scope="col">Session</th>
        <th scope="col">State</th>
        <th scope="col" class="is-num" aria-sort="descending"><button class="desk-sort" type="button">Tokens<desk-icon name="chevron-down" size="12"></desk-icon></button></th>
      </tr>
    </thead>
    <tbody>
      <tr aria-selected="true">
        <th scope="row">Plan the release</th>
        <td>Running <span class="desk-badge" data-tone="attention">Waits for you</span></td>
        <td class="is-num">48,120</td>
      </tr>
      <tr>
        <th scope="row">Fix the sign-in page</th>
        <td>Done</td>
        <td class="is-num">9,304</td>
      </tr>
    </tbody>
  </table>
</div>
```

```html
<h2>Waiting <span class="desk-count" data-tone="attention">3</span></h2>
```

What is copied keeps its lines, and a long one scrolls. What is read, such as a log or a command,
wraps (`is-wrap`). A box that can scroll takes the focus (`tabindex="0"`) and has a name.

```html
<pre class="desk-code is-wrap" tabindex="0" aria-label="What the build wrote">Done in 4.2 s</pre>
```

With its name over it and what can be done with it at the end, it is a `<figure>`. A file's name or a
language is a `<code>`, other words a `<span>`.

```html
<figure class="desk-code">
  <figcaption class="desk-code-head">
    <code class="desk-code-name">app.json</code>
    <button class="desk-btn desk-btn-quiet is-xs" type="button"><desk-icon name="copy" size="14"></desk-icon>Copy</button>
  </figcaption>
  <pre><code>{ "id": "endue.notes" }</code></pre>
</figure>
```

## Checks

- At 360px wide the sidebar is a strip, two stats stand side by side and only the table scrolls sideways.
- Look at it in both schemes, in high contrast and in forced colours.
- `pnpm exec vitest run packages/ui` (`pages.test.ts` holds the sheets, this page and the errors guide
  to each other) and `just test-e2e forced-colors.spec.ts` after a change to a part.
