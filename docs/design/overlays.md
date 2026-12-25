# Dialogs, sheets, banners and toasts

What an app asks before it goes on, what it shows beside a list, what it says about the whole page, and
what it says about the thing just done. They are the design system's (`packages/ui/src/overlays.css`), so a
page that links `/_desk/base.css` has them and every theme, design system, scheme and contrast setting
reaches them. A dialog is the browser's own `<dialog>`, so the focus stays in it and comes back. ADR 0956
says why.

[The design system](../design-system.md) holds here too: its colour roles, text sizes, icons and words. A
failure is worded as [the error guide](errors.md) has it, and what is in a dialog as [the form
guide](forms.md) has it.

## Which part

| To | Part | Instead of it, when |
| --- | --- | --- |
| Say that a press went through, or did not | `toast` | the app has a line at its foot: `showStatus`; why takes more than a line: `.desk-error-panel` |
| Say what holds for the whole page while it lasts | `.desk-banner` | it is about one part of the page: `.desk-callout` in that part |
| Ask before what cannot be undone, or costs | `confirmDialog` | it can be undone: do it, and give "Undo" in the toast |
| Ask for a few things before going on | `openDialog`, or `<dialog class="desk-dialog">` | the page should stay in sight: `.desk-popover` |
| Show one thing of a list beside it | `.desk-sheet` | it is read or worked on for long: a page or a window of its own |

## Rules

1. **Ask only what cannot be undone.** Everything else is done at once, and the toast has the way back.
2. **The title is the question, with what and how many:** "Delete 12 notes?" Under it is what goes and what
   stays. The button has the title's verb, "Delete 12 notes", never "OK" or "Yes".
3. **What takes something away is pressed on purpose.** Its button is red, the focus starts on Cancel, and
   Enter in a field does not press it. Escape, a press outside and Cancel are all a no.
4. **The buttons are at the end, the one it leads to last.** It alone is filled. A second way out stands
   at the start (`.is-start`), without a colour: a "Delete" beside "Save" asks before it deletes.
5. **A toast says what the button said.** "Archive" becomes "3 notes archived". It is one sentence, with one
   button at most. One that went through leaves by itself; a failure stays, and has "Try again" where that
   can help.
6. **A banner is there as long as what it says is true,** and goes by itself. One at a time, under the
   toolbar. It says how things stand and what the person can still do: "You are offline. What you write is
   sent when you are back." It has a colour only when it needs the person.
7. **Nothing stands over a dialog** but a list or a month of its own field, and a toast.

## Markup

A dialog that is in the page is opened with `showModal()`. Its parts are its head, its body, which scrolls
when it is long, and its foot; a window too short for that scrolls all three as one. A form may hold them.
`.is-wide` is for a form in two columns or a list to choose from.

```html
<dialog class="desk-dialog" aria-labelledby="new-title">
  <div class="desk-dialog-head">
    <div>
      <h2 class="desk-dialog-title" id="new-title">New project</h2>
      <p class="desk-hint">A folder with a board of its own.</p>
    </div>
    <button class="desk-icon-btn is-xs" type="button" aria-label="Close"><desk-icon name="close"></desk-icon></button>
  </div>
  <div class="desk-dialog-body">
    <label class="desk-form-field"><span>Name</span><input class="desk-field" name="name" /></label>
  </div>
  <div class="desk-dialog-foot">
    <button class="desk-btn desk-btn-quiet is-start" type="button">Choose a folder</button>
    <button class="desk-btn" type="button">Cancel</button>
    <button class="desk-btn desk-btn-primary" type="button">Create</button>
  </div>
</dialog>
```

A sheet is the last thing in the row that has the list (`.desk-columns`). It has the same parts, a button
that closes it always among them, and Escape closes it too. Under 640px it has the whole row, and the list
is out of sight and out of reach until it is closed.

```html
<div class="desk-columns">
  <main class="desk-pane">The list</main>
  <aside class="desk-sheet" aria-labelledby="one">
    <div class="desk-dialog-head">
      <h2 class="desk-dialog-title" id="one">Morning summary</h2>
      <button class="desk-icon-btn is-xs" type="button" aria-label="Close"><desk-icon name="close"></desk-icon></button>
    </div>
    <div class="desk-dialog-body">
      <dl class="desk-facts">
        <div class="desk-fact"><dt>Runs</dt><dd>Weekdays, 8:30</dd></div>
      </dl>
    </div>
  </aside>
</div>
```

A banner stands under the toolbar, from edge to edge. `data-tone` is `warning` for what the person should
know before they go on and `danger` for what has stopped; without one it only tells.

```html
<div class="desk-banner" data-tone="warning" role="status">
  <desk-icon class="desk-banner-icon" name="wifi-off"></desk-icon>
  <p>You are offline. What you write is sent when you are back.</p>
  <button class="desk-btn is-xs" type="button">Connect</button>
</div>
```

`<desk-dialog>` and `<desk-toast>` are the same as elements, for a page that has one of its own in its
markup.

## Calls

Three functions of `@endue-ai/ui`. Their own words ("Cancel", "Close") are in the language of the page.

```js
import { confirmDialog, openDialog, toast } from "@endue-ai/ui";

// Three stand at the corner at most, and the same words said twice are one. It went through: five
// seconds, eight with a button. A failure stays until it is closed.
toast("3 notes archived", { tone: "success", action: { label: "Undo", run: restore } });
toast("The photo was not sent", {
  tone: "error",
  detail: "The connection was lost. The photo is still here.",
  action: { label: "Try again", run: send },
});
const work = toast("Writing the PDF…", { tone: "working" });
work.update("The PDF is in Downloads", { tone: "success" });

// Whatever is not a yes is a no.
const sure = await confirmDialog({
  title: "Delete 12 notes?",
  body: "They do not go to the bin. The pictures in them stay in your folder.",
  action: "Delete 12 notes",
  danger: true,
});

// The first field has the focus, and what is in it is selected. Enter in a field presses the last button.
// A press outside closes it until something is typed.
const dialog = openDialog({ title: "Rename", body: name, actions: [cancel, save] });
save.addEventListener("click", () => dialog.close());
```

## Checks

- With the keys alone: the focus is in the dialog as it opens, Tab does not leave it, Escape closes it and
  the focus is back where it was.
- At 360px wide the buttons are all in sight, and a sheet has the list's place until it is closed.
- With a long title, a long list in the body and the words of another language: the head and the foot stay
  in sight, and what is between them scrolls.
- Look at it in both schemes, in high contrast and in forced colours.
- `pnpm exec vitest run packages/ui` (`overlays.test.ts` holds the sheet and this page to each other) and
  `just test-e2e overlays.spec.ts forced-colors.spec.ts` after a change to a part.
