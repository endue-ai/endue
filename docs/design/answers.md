# Answers: the parts of a page that answers at a glance

One family of parts for a page a person reads in seconds: Eris's answers, a dashboard, a calculator, a
report, an app Eris makes. They are the design system's (`packages/ui/src/answer.css`,
`answer-figures.css`, `answer-controls.css`), so a page that links `/_desk/base.css` has them and every
theme, design system, scheme and contrast setting reaches them. ADR 0894 says why they look as they do,
ADR 0895 why they are the kit's. `examples/app-hello-answer` is a working page of them.

[The design system](../design-system.md) holds here too: its colour roles, text sizes, icons and words.
This page adds what an answer needs on top. For a list to browse, a form or a document, use that page's
components instead.

## Rules

1. **One surface.** The page, or the popover it is in, is the only card. Parts stand on it 20px apart,
   which `.desk-answer` gives. What belongs together shares a well (`.desk-well`): the sunken surface
   with the card's corners, no edge and no shadow. Never a card around a part, never a well in a well.
2. **The answer first.** One sentence (`.desk-lead`) says it, with its number in it. Then what it comes
   from, then what the person can set or do. A title that only names the topic is not a lead.
3. **Size gives the order.** The lead, a number that stands alone, a number in a row: each has its size.
   Add no size, weight or colour to make something matter more; move it up or leave the rest out.
4. **Light one thing.** A chart lights the one position the page is about (`highlight`), a set of
   options has one best (`data-best`), steps have one the person is on (`aria-current="step"`). With two
   lit, none is.
5. **Ink marks, colour is data's.** The one lit thing and the main action take ink. Bars, lines, spans
   and meters take the chart colours, in order. A chosen chip or tab takes the hover surface.
6. **What is set moves what is seen.** A control stands next to what follows it, and that changes while
   it moves: no button to work it out. A chart keeps its element, so its marks glide.
7. **Say the unit and the source.** A number has its unit beside it (`.desk-unit`), a chart its unit on
   the element and where its values are from under it (`.desk-source`), with the time when they age.
8. **Twelve parts at most.** More is a page of its own, or tabs (`.desk-answer-tabs`).

## Which part

| To show | Part | Instead of it, when |
| --- | --- | --- |
| The answer | `.desk-lead` | |
| One number | `.desk-number` | |
| Two to four numbers to compare | `.desk-numbers`, each a `.desk-number.desk-well` | five or more: a table |
| Names with their values | `.desk-facts` | |
| A few short points | `.desk-points` | |
| Two or three ways to go | `.desk-options`, each a `.desk-option.desk-well` | values to compare one by one: a table |
| Values by row and column | `.desk-answer-table` around a `<table>` | a hundred rows: `<desk-table>` |
| How a value changes or compares | `.desk-figure` with `<desk-universal-view type="chart">` | two values: two numbers |
| When things are in a day | `.desk-day` | several days: a calendar view |
| How far of how much | `.desk-meter` | |
| A number to set between two ends | `.desk-control` with `.desk-range` | an exact number to type: `.desk-field` |
| A small count to set | `.desk-control` with `.desk-stepper` | |
| Things to do, in any order | `.desk-ticks` | |
| Things to do in order | `.desk-steps` | three short ones that need no text: `.desk-points` in an `<ol>` |
| A choice, or a line to send next | `.desk-replies` | |
| One answer seen two to five ways | `.desk-answer-tabs` | |

A chart is `bar` for up to about twelve things, `line` for a value over time and `sparkline` for a
trend beside a number (`options.chart`,
[ADR 0887](../adr/0887-a-chart-is-read-against-an-axis-and-pressed.md)). Several series take a `group`
on each entry, five at most; the tag with their values then waits until the person points.

## Markup

Everything goes in one `<main class="desk-answer">`, in the order it is read. It is as wide as what
holds it: 560px reads well. `packages/runtime/e2e/answer-kit.spec.ts` draws the parts below in a page
and holds them to the same parts of Eris's, so what is here can be copied.

```html
<p class="desk-lead">Save 500 a month and you have 18,950 in three years.</p>
```

A number says which way it went in words too (`aria-label`). In a row the numbers are one size: put
`data-long` on `.desk-numbers` when the longest has little room, `data-long="more"` when it has less,
and `data-digits` when it has nine characters or more.

```html
<div class="desk-number">
  <div class="desk-number-head"><span class="desk-number-label">In three years</span></div>
  <span class="desk-number-value">
    18,950<span class="desk-unit">USD</span>
    <span class="desk-trend" data-trend="up" role="img" aria-label="Up"><desk-icon name="arrow-up" size="14"></desk-icon></span>
  </span>
  <span class="desk-number-note">950 of it is interest.</span>
</div>
```

```html
<div class="desk-numbers">
  <div class="desk-number desk-well">
    <div class="desk-number-head">
      <span class="desk-number-label">Paid in</span>
      <span class="desk-trend" data-trend="flat" role="img" aria-label="No change"><desk-icon name="minus" size="14"></desk-icon></span>
    </div>
    <span class="desk-number-value">18,000<span class="desk-unit">USD</span></span>
  </div>
  <div class="desk-number desk-well">
    <div class="desk-number-head"><span class="desk-number-label">Interest</span></div>
    <span class="desk-number-value">950<span class="desk-unit">USD</span></span>
  </div>
</div>
```

```html
<dl class="desk-facts">
  <div class="desk-fact"><dt>Rate</dt><dd>3.5% a year</dd></div>
  <div class="desk-fact"><dt>Months</dt><dd data-number>36</dd></div>
</dl>
```

```html
<ul class="desk-points">
  <li>Take money out any day</li>
  <li>Paid every month</li>
</ul>
```

```html
<div class="desk-options">
  <section class="desk-option desk-well" data-best>
    <div class="desk-option-head">
      <h2 class="desk-option-title">Savings account</h2>
      <span class="desk-option-best">Best pick</span>
    </div>
    <ul class="desk-option-points"><li>Take money out any day</li><li>3.5% a year</li></ul>
  </section>
  <section class="desk-option desk-well">
    <div class="desk-option-head"><h2 class="desk-option-title">Fixed deposit</h2></div>
    <ul class="desk-option-points"><li>Locked until the end</li><li>4.1% a year</li></ul>
  </section>
</div>
```

`data-number` goes on every cell of a column of numbers, its name too.

```html
<div class="desk-answer-table">
  <table>
    <thead><tr><th scope="col">Year</th><th scope="col" data-number>Saved</th></tr></thead>
    <tbody>
      <tr><td>1</td><td data-number>6,097</td></tr>
      <tr><td>2</td><td data-number>12,411</td></tr>
    </tbody>
  </table>
</div>
```

A chart takes its values from a script (below) and is 168px high; `--chart-height` on it gives it more.
The button at its end shows the same values as a table: it hides the chart, shows a
`.desk-answer-table` in the same `.desk-figure` and sets `aria-pressed`. The names of a table there stay
in sight on the page's card, or on the surface that `--surface` says it stands on. Leave the button out
where the page has the values in words.

```html
<figure class="desk-figure">
  <desk-universal-view type="chart" unit="USD" highlight="2"></desk-universal-view>
  <figcaption class="desk-figure-foot">
    <span class="desk-source">At 3.5% a year, paid every month.</span>
    <button class="desk-icon-btn desk-figure-switch" type="button" aria-label="Table" aria-pressed="false"><desk-icon name="table"></desk-icon></button>
  </figcaption>
</figure>
```

A span stands at its share of the track: here the day runs from 09:00 to 13:00. `data-kind` is `busy`
(the usual), `free` or `mark`, a moment whose name starts at its line.

```html
<div class="desk-day">
  <div class="desk-day-track">
    <div class="desk-day-lane" aria-hidden="true"><span class="desk-day-line" style="left: 50%"></span></div>
    <div class="desk-day-lane" role="list">
      <div class="desk-span" role="listitem" data-kind="busy" aria-label="09:00–10:00 Stand-up" style="left: 0%; width: 25%"><span class="desk-span-title">Stand-up</span></div>
      <div class="desk-span" role="listitem" data-kind="free" aria-label="11:00–13:00 Free" style="left: 50%; width: 50%"><span class="desk-span-title">Free</span></div>
    </div>
  </div>
  <div class="desk-day-hours" aria-hidden="true">
    <span class="desk-day-hour" data-at="start" style="left: 0%">09:00</span>
    <span class="desk-day-hour" style="left: 50%">11:00</span>
    <span class="desk-day-hour" data-at="end" style="left: 100%">13:00</span>
  </div>
</div>
```

```html
<div class="desk-meter">
  <div class="desk-meter-head">
    <span class="desk-meter-label">Saved</span>
    <span class="desk-meter-value">9<span class="desk-unit"> / 36 months</span></span>
  </div>
  <div class="desk-meter-track" role="progressbar" aria-label="Saved" aria-valuemin="0" aria-valuemax="36" aria-valuenow="9">
    <div class="desk-meter-fill" style="width: 25%"></div>
  </div>
</div>
```

One control right after another shares its well.

```html
<div class="desk-control">
  <div class="desk-control-head">
    <label class="desk-control-label" for="monthly">Each month</label>
    <output class="desk-control-value" for="monthly">500<span class="desk-unit">USD</span></output>
  </div>
  <input class="desk-range" id="monthly" type="range" min="100" max="2000" step="100" value="500" />
  <div class="desk-control-ends" aria-hidden="true"><span>100</span><span>2,000</span></div>
</div>
```

```html
<div class="desk-control">
  <div class="desk-control-head">
    <span class="desk-control-label" id="years-name">Years</span>
    <div class="desk-stepper" role="group" aria-labelledby="years-name">
      <button class="desk-icon-btn" type="button" aria-label="Fewer"><desk-icon name="minus"></desk-icon></button>
      <output class="desk-control-value">3</output>
      <button class="desk-icon-btn" type="button" aria-label="More"><desk-icon name="plus"></desk-icon></button>
    </div>
  </div>
</div>
```

The check is the kit's; its box is drawn right after it.

```html
<ul class="desk-ticks">
  <li>
    <label class="desk-tick-row">
      <input class="desk-check" type="checkbox" checked />
      <span class="desk-tick" aria-hidden="true"><desk-icon name="check" size="14"></desk-icon></span>
      <span class="desk-tick-text">Open the account</span>
    </label>
  </li>
  <li>
    <label class="desk-tick-row">
      <input class="desk-check" type="checkbox" />
      <span class="desk-tick" aria-hidden="true"><desk-icon name="check" size="14"></desk-icon></span>
      <span class="desk-tick-text">Set up the monthly transfer</span>
    </label>
  </li>
</ul>
```

A step that is done has `data-done` and a check in its node; the one the person is on has
`aria-current="step"`, and its text is open. A closed one's text is `inert`, so no key goes there.

```html
<div class="desk-steps">
  <ol class="desk-steps-list">
    <li class="desk-step" data-done>
      <button class="desk-row desk-step-name" type="button">
        <span class="desk-step-node" aria-hidden="true"><desk-icon name="check" size="14"></desk-icon></span>
        <span class="desk-step-title">Choose a bank</span>
      </button>
    </li>
    <li class="desk-step" aria-current="step">
      <button class="desk-row desk-step-name" type="button" aria-expanded="true">
        <span class="desk-step-node" aria-hidden="true">2</span>
        <span class="desk-step-title">Open the account</span>
      </button>
      <div class="desk-step-text"><p>Bring an ID, or use the bank's app.</p></div>
    </li>
    <li class="desk-step">
      <button class="desk-row desk-step-name" type="button" aria-expanded="false">
        <span class="desk-step-node" aria-hidden="true">3</span>
        <span class="desk-step-title">Set up the transfer</span>
      </button>
      <div class="desk-step-text" inert><p>The day after payday.</p></div>
    </li>
  </ol>
  <div class="desk-steps-nav">
    <span class="desk-steps-count" aria-live="polite">2 / 3</span>
    <button class="desk-btn desk-btn-quiet" type="button">Previous</button>
    <button class="desk-btn desk-btn-primary" type="button">Next</button>
  </div>
</div>
```

A chosen reply has `aria-pressed="true"`; one that is sent with a press has an arrow after its words.

```html
<div class="desk-replies" role="group" aria-label="How long">
  <button class="desk-chip" type="button" aria-pressed="true">Three years</button>
  <button class="desk-chip" type="button" aria-pressed="false">Five years</button>
  <button class="desk-chip" type="button">Remind me on payday<desk-icon name="arrow-up" size="14"></desk-icon></button>
</div>
```

```html
<div class="desk-answer-tabs">
  <div role="tablist" aria-label="Account">
    <button class="desk-tab" role="tab" type="button" aria-selected="true">Savings</button>
    <button class="desk-tab" role="tab" type="button" aria-selected="false">Deposit</button>
  </div>
  <div role="tabpanel"><ul class="desk-points"><li>3.5% a year</li></ul></div>
</div>
```

## In a script

```js
import { fillRange } from "@endue-ai/ui";

// The slider's fill follows its handle; after setting its value in code, call what this returns.
const refill = fillRange(document.querySelector("#monthly"));

// A chart: its kind once, its values each time they change. Giving `data` again moves its marks.
const chart = document.querySelector("desk-universal-view");
chart.view = { type: "chart", options: { chart: "bar" } };
chart.data = {
  entries: [
    { id: "y1", title: "Year 1", value: 6097 },
    { id: "y2", title: "Year 2", value: 12411 },
    { id: "y3", title: "Year 3", value: 18950 },
  ],
};
```

## In Eris's answers

A brain gives Eris the same parts as data (`desk.eris.card`, or a `part` among her words), and
`packages/runtime/src/eris-answer` draws them with these classes. Her place adds only what is hers: where
it hangs, its pages and how it comes in. The apps and sketches she makes are pages of this kit
(`packages/runtime/src/eris-make`). A new part starts here, in the kit, then becomes one of hers.

## Checks

- One thing is lit in each part, and one part carries the answer when the page is seen small.
- At 360px wide numbers keep their line, an option's words have room and nothing scrolls sideways but
  a table. Under 300px options stand under each other.
- Look at it in both schemes, in high contrast and with reduced motion.
- After a change to a part: `pnpm exec vitest run packages/ui` (`answer.test.ts` holds the sheets and
  this page to each other, `range.test.ts` the slider's fill) and `just test-e2e answer-kit.spec.ts
  forced-colors.spec.ts` (the markup above against Eris's answers, each state in forced colours).
