# Forms and controls

What a person fills in, chooses and presses: fields with their names, hints and errors, checks and
switches, a list or a month to pick from, the states of a button, and where files are dropped. They are
the design system's (`packages/ui/src/controls.css`, `form.css`), so a page that links `/_desk/base.css`
has them and every theme, design system, scheme and contrast setting reaches them. Each is the browser's
own control with a class, so the keys, a reader and the system's own menus work as anywhere. ADR 0955
says why.

[The design system](../design-system.md) holds here too: its colour roles, text sizes, icons and words.
What is wrong with a field is said as [the error guide](errors.md) has it.

## Which part

| To ask for | Part | Instead of it, when |
| --- | --- | --- |
| A few words, a number, a password | `.desk-field` in a `.desk-form-field` | it finds something: `type="search"` |
| One of up to five | radio buttons in a `.desk-choices` | two to four views of one thing: `.desk-tabs` |
| One of more than five | `<select class="desk-field">` | the list is long, or the person may type what it lacks: `combobox` |
| A day | `<input type="date" class="desk-field">` with `dateField` | the calendar is the page itself: `monthPicker` |
| To turn a thing on or off | a switch: `.desk-check` with `role="switch"` | it is picked for something later: a plain `.desk-check` |
| Files | `.desk-drop` with `fileDrop` | the page shows files already: `fileDrop` on their list |
| A few settings of one thing | `.desk-popover` with `popover` | it must be answered first: `openDialog` ([the overlay guide](overlays.md)); each is a command: `.desk-menu` |

## Rules

1. **Every field has a name in sight,** over it (`.desk-form-field`), or beside it where the window is
   short of height (`.desk-form.is-side`). A placeholder is an example, never the name.
2. **A switch acts now, a check waits.** A switch turns something on or off as it is pressed, and it stays
   so: Wi-Fi, a notice, "Group by stack". A check is a pick: a row to act on, an option its button reads,
   the kinds a list shows.
3. **Say what may be left out, not what is needed.** A field most people leave empty has "optional" after
   its name; one that is needed says nothing.
4. **A hint is there before the field is filled, an error after.** The hint says what the field does in a
   sentence. The error says what to change, under the field that has it (`showFieldError`).
5. **One field to a line.** Only fields that are one thing, such as a host and its port, share one. The
   buttons are at the end of the form, the filled one last.
6. **A button says what goes on.** While its work runs it has `aria-busy="true"` and says so in its words
   ("Saving…"). `aria-pressed` is for a button that is on.

## Markup

A form is one column no wider than a line reads well. A field is the `<label>` around its name, the
control and the hint. With an error, a button or two controls in it, it is a `<div>`, so that pressing the
words does not press the button; its name is then a `<label for="…">`, or a `.desk-label` for a group.

```html
<form class="desk-form">
  <label class="desk-form-field">
    <span>Name</span>
    <input class="desk-field" name="name" />
    <span class="desk-hint">Lists and mentions show it as it is.</span>
  </label>
  <div class="desk-form-row" style="--desk-form-columns: minmax(0, 1fr) 11ch">
    <label class="desk-form-field"><span>Address</span><input class="desk-field" name="host" placeholder="studio.local" /></label>
    <label class="desk-form-field"><span>Port</span><input class="desk-field" name="port" inputmode="numeric" placeholder="5432" /></label>
  </div>
  <div class="desk-form-field">
    <label for="folder">Folder <small>optional</small></label>
    <input class="desk-field" id="folder" aria-invalid="true" aria-describedby="folder-error" />
    <p class="desk-field-error" id="folder-error">There is no folder with this name. Check the letters.</p>
  </div>
  <section class="desk-form-section" aria-labelledby="signing-in">
    <h3 class="desk-form-title" id="signing-in">Signing in</h3>
    <div class="desk-form-field" role="group" aria-labelledby="site">
      <span class="desk-label" id="site">Site</span>
      <div class="desk-affix"><span>https://</span><input class="desk-field" aria-labelledby="site" /></div>
    </div>
  </section>
  <div class="desk-form-actions">
    <button class="desk-btn" type="button">Cancel</button>
    <button class="desk-btn desk-btn-primary">Add</button>
  </div>
</form>
```

In a dialog or a side panel that is short of height, the names stand beside their fields, in a column as
wide as the longest. Under 340px they go over them again.

```html
<div class="desk-form is-side">
  <label class="desk-form-field"><span>Status</span><select class="desk-field"><option>In progress</option></select></label>
  <label class="desk-form-field"><span>Due</span><input class="desk-field" type="date" /></label>
</div>
```

Checks and radio buttons have their words in the label, and a second line for what they do. Those that
answer one question are a `<fieldset>` with its `<legend>`.

```html
<fieldset class="desk-choices">
  <legend>Keep the copies</legend>
  <label class="desk-choice"><input class="desk-check" type="radio" name="keep" checked /><span>On this computer</span></label>
  <label class="desk-choice"><input class="desk-check" type="radio" name="keep" /><span>In a folder<span class="desk-choice-desc">Any folder that another computer reads too.</span></span></label>
</fieldset>
```

A setting has its name and what it does at the start and its control at the end. Settings one after
another have a hairline between them.

```html
<label class="desk-setting">
  <span class="desk-setting-text">Start with the computer<span class="desk-hint">It waits in the menu bar.</span></span>
  <input class="desk-check" type="checkbox" role="switch" checked />
</label>
```

A button is `is-xs` in a dense bar, `is-md` beside a field and `is-lg` alone on a page. Two for one thing
stand together, and one with other ways to do the same has them in a menu.

```html
<div class="desk-btns">
  <button class="desk-btn is-xs" type="button" aria-pressed="true">Wrap lines</button>
  <button class="desk-btn is-md" type="button" aria-busy="true">Saving…</button>
  <button class="desk-btn is-lg" type="button">Connect</button>
  <span class="desk-split">
    <button class="desk-btn desk-btn-primary" type="button">Commit</button>
    <button class="desk-btn desk-btn-primary" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="Other ways to commit"><desk-icon name="chevron-down"></desk-icon></button>
  </span>
</div>
```

A place for files says what fits it and has a button too, since not everyone can drag.

```html
<div class="desk-drop">
  <strong>Drop a picture here</strong>
  <p>PNG or JPEG, 5 MB at most.</p>
  <button class="desk-btn" type="button">Choose a file</button>
</div>
```

A panel beside its button is in the page, closed, with a name.

```html
<button class="desk-btn" id="show" type="button">Columns</button>
<div class="desk-popover" id="columns" aria-label="Columns" hidden>
  <label class="desk-choice"><input class="desk-check" type="checkbox" checked /><span>Size</span></label>
</div>
```

A field with another look than `.desk-field` has the kit's search icon with `.desk-search` and a select's
chevron with `.desk-select`.

## Calls

Five functions of `@endue-ai/ui` for what the browser has no part to style. Their lists and panels are over
the page, whatever scrolls or clips the field. They draw their own markup, in the language of the page.

```js
import { combobox, dateField, fileDrop, monthPicker, popover } from "@endue-ai/ui";

// What is typed narrows the list; the arrows and Enter take a row; Escape closes it and nothing else.
const zones = combobox(zone, { options: [{ value: "Asia/Seoul", note: "UTC+9" }] });
zones.offer(others);
// Several values in one field: the list is for the last one.
combobox(to, { options: people, separator: "," });

// The field stays the browser's; its button opens a month that begins on the week's first day here.
dateField(due, { weekStart: () => 1 });
monthPicker(place, { value: "2026-12-24", pick: (day) => show(day) });

// The focus goes in and comes back; Escape and a press elsewhere close it.
popover(button, panel, { opens: draw });

// Only files; a word or a card dragged over it passes. While they hang there it has `data-desk-drop`,
// the mark that the app SDK gives where a drag from another window would land.
const stop = fileDrop(place, (files) => add(files));
```

## Checks

- With the keys alone: Tab goes through the form in the order it is read, and the focus is always in sight.
- At 360px wide no field is cut and the fields of a row stand one under another.
- With the longest words of another language, and in Korean: a name wraps, a button does not.
- Look at it in both schemes, in high contrast and in forced colours.
- `pnpm exec vitest run packages/ui` (`forms.test.ts` holds the sheets and this page to each other) and
  `just test-e2e forms.spec.ts forced-colors.spec.ts` after a change to a part.
