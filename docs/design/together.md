# A page two people use together

An app Eris made can be used with a friend, each on their own desk (ADR 0964). The page says who uses it, and
what the friend changed is seen as it comes. The three parts are the design system's
(`packages/ui/src/together.css`), so a page that links `/_desk/base.css` has them.
[The design system](../design-system.md) holds here too.

| To | Part | Instead of it, when |
| --- | --- | --- |
| Say who uses this together | `.desk-together` | one person does: nothing |
| Say whose change a row was | `.desk-by`, at the row's end | the change is the reader's own; it is a history: `.desk-timeline` |
| Show what changed just now | `.desk-lit` on the row, `.is-new` for one that was not there | nobody else uses the page: nothing |

## Rules

1. **A change is lit once, on both desks.** Her gold goes over the row and is gone in 1.4 seconds. Another's has their
   name at the row's end until the row changes again; the person's own has none: the light says that it goes over.
2. **The person's own work stands still.** A field somebody types in is not drawn again, the caret stays where it
   is, and what comes meanwhile waits until the letters are put together.
3. **The names are who, not how many:** the owner first, one line under the page's title, muted. When it is not
   used together any more the line goes.
4. **Less movement keeps the light** and drops the way a new row comes in.

## Markup

A page Eris makes gets this from its `desk` object: `desk.watch(key, (value, { by, touched }) => …)` hears what a
friend changed, `desk.light(row, by, isNew)` lights the row and sets the name, and the desk writes the line, in
the element with `data-desk-together` where the page has one, else at its top
(`packages/runtime/src/eris-make/page-together.ts`).

```html
<h1>Shopping</h1>
<p class="desk-together" data-desk-together>Mina · Jun are using this together</p>
<ul class="desk-list">
  <li class="desk-row">Milk</li>
  <li class="desk-row desk-lit is-new">Tangerines<span class="desk-by">Jun</span></li>
</ul>
```

## Checks

- Look at it in both schemes, with a name of thirty letters and in forced colours, where the name still has its
  words and the light may be gone.
- `pnpm exec vitest run packages/ui/src/together.test.ts` holds the sheet and this page to each other;
  `just test-e2e app-together` shows a page of each side.
