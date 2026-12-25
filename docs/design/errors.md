# Errors a person can read

One family of parts for a failure, wherever it shows: a field, a part of a page, a whole app. They are the
design system's (`packages/ui/src/errors.css`), so a page that links `/_desk/base.css` has them, and
`@endue-ai/ui` draws them from a caught error ([From a caught error](#from-a-caught-error)). ADR 0943 says why
they look as they do, ADR 0932 where the words come from. [The design system](../design-system.md) holds
here too.

A failure used to be a paragraph in the danger colour, often the error's own text. The longer it was the
harder it was to read, and what to do was somewhere inside it. Now the words are plain text, in one
order, and the error's own text is one press away.

## Which part

| What failed | Part | Example |
| --- | --- | --- |
| One field's value | `.desk-field-error` | "There is a project with this name. Choose another." |
| A part of a page | `.desk-error-panel` | "The file was not saved." |
| One row or a narrow place | `.desk-error-panel.is-compact` | "3 of 40 photos could not be read." |
| The whole app or page | `.desk-error-page` | "Docker is not answering." |
| What the person just pressed | a `toast` with `tone: "error"` ([the overlay guide](overlays.md)), or a panel beside the button | "The photo was not sent." |
| The last thing an app did | [its status line](#the-status-line), `.desk-status-line` | "The photo could not be shown in Finder." |
| A step of an agent's work | the row of her turn's card, or `.desk-work` | "Mail did not send: sign in again." |

What still works stays on the page: a failed refresh keeps the last rows, a form keeps what was written.

## The order

1. **What happened** (`-title`), in the person's words: "The file was not saved." Not a code, not the name of
   a function, not "Something went wrong."
2. **Why** (`-cause`), when it is known, with its numbers: "The disk has 120 MB left and the file needs 350 MB."
   When it is not known, say so: "We do not know why."
3. **What to do** (`-fix`), starting with a verb, and what was kept: "Free some space, or save it somewhere
   else. Your changes are still here." Then, for work of many steps, how far it went (`-also`): "Stopped
   after 3 of 10 files."
4. **The button that does it** (`-actions`): "Try again", "Save as…", "Sign in". One is primary at most.
5. **Details** (`-details`), closed: the code, the time to the second, the app and its version, the error's own
   text, and a way to copy them. Never a token, a password or a home folder's path.

Leave out a part that has nothing to say. A title and a button are often enough.

## Tone

`data-tone` says what kind it is; without one it is a failure.

| Tone | For | `role` |
| --- | --- | --- |
| (none) or `danger` | It failed | `alert` for a new one |
| `warning` | It worked in part, or will fail soon | `status` |
| `attention` | It goes on once the person does something: sign in, allow, choose | `status` |

The words are `text` in every tone. Only the icon, the edge and the light surface have the colour, and the
icon is there so that colour is never the only sign.

## From a caught error

A page says what happened; the error's kind says why and what to do, in the desk's language, and its own text
goes behind Details with the code, the time and a Copy button. Give the page an empty place for it from the
start:

```html
<div id="error" hidden></div>
```

```js
import { showError } from "@endue-ai/ui";

const place = document.querySelector("#error");
try {
  await save();
  showError(place, null); // hides it
} catch (error) {
  showError(place, { title: strings.saveFailed, error, retry: save });
}
```

`errorPanel(document, …)` makes a new element of the same, for a page that draws itself anew. Both take:

| Field | For |
| --- | --- |
| `title` | What happened, in the page's words. Without it: "That did not go through" |
| `error` | What was caught, as it came: never its `message` in the title |
| `retry` | Adds "Try again", which runs this |
| `actions` | Other buttons, the first one first |
| `cause`, `fix` | Why and what to do, when the page knows better than the kind. Either one leaves the kind out |
| `also` | How far the work went before it failed, after what to do |
| `text` | In place of `title`: a failure the page already has as one worded text. It is split at its first sentence, and the words of `error` in it move to Details |
| `tone`, `icon` | `warning` for what worked in part, `attention` for what waits for the person. A permission not given and a sign-in that ended take `attention` and a lock by themselves |
| `dismiss` | Adds a close button, for a failure that has been read: it runs this |
| `look` | `"compact"` for a row or a narrow place, as one text; `"page"` in place of the whole page |
| `facts`, `details` | More for Details: `[["App", "Notes 1.4.0"]]`, a log |

Call `showError` at every draw if that is simplest: the same failure leaves the panel as it is, with its
Details open and the focus where it was, and a screen reader hears it once. `failureWords(error, language)`
gives the words alone, for a chip, and `failureKind(error)` the kind, for a page that offers "Sign in" when
the kind is `signedOut`.

## Whose words an error has

What a service or a connector wrote for the person to read is a `cause`; what a system or a server wrote for a
log is an `error`. Four functions tell them apart:

- `caught(error, title)` makes the panel of anything a page catches. A system's error goes behind Details, the
  sentence another app's command answered is the cause, and a sentence the page made itself stays as it is.
- `reported(text, title)` does it for a text: what a server answered, what a run left in its log.
- `worded(said, error)` is the error to throw where a caller shows its message, as the desk does with a file
  that does not open and an agent with a command that failed. It reads `said`, what happened, and then why.
  Caught again, it is the same panel. Its message is also the text of an app's own toast.
- `failureNotice(error)` is why and what to do as one text, for the body of a notification (`ui.notify`) whose
  title says what happened. A notification has no Details.

## The status line

Many apps have one line at their foot that says how the last thing went. `showStatus` draws it: a sentence as
text, a failure as the compact panel, with a button that puts it away once it is read. The line is on the page
from the start, so that a screen reader hears what changes in it, and takes no room while it is empty:

```html
<div id="status" class="desk-status-line" role="status"></div>
```

```js
import { caught, showStatus } from "@endue-ai/ui";

const status = document.querySelector("#status");
try {
  showStatus(status, strings.saving);
  await save();
  showStatus(status, null);
} catch (error) {
  showStatus(status, caught(error, strings.saveFailed));
}
```

Not all that ends is a failure. What the person stopped ("Opening trip.zip was cancelled.") and an end they
reached ("This is the last photo.") are sentences. What worked in part, or what the app does not do ("Trip.rar
is encrypted"), is a panel with `tone: "warning"`. What the person can do now, a list that is empty for one, is
not for this line.

A foot that always says something (the branch, the time of the last look, what is selected) stays one line
high. The sentences are its own, and a failure goes in a status line right above it, until the person puts it
away or the next thing goes through. Git Studio, Database, Network and Ports do so.

## In the desk's own windows

Settings, a space, an agent's window, the Theme and Design studios and the folder panel say it as an app's
page does, through `packages/runtime/src/failure/`, which adds what a page has from base.css: `failure(panel)`
where a view draws itself anew (`render`), `failureLine(panel)` for one text in a row, `showError(host, panel)`
and `showStatus(line, said)` for a place that stays. A `<desk-agent-session>` takes its page's own panel in the
slots `trouble`, at the end of the transcript, and `list-trouble`, under the list of sessions.

Say what was being done, not what was called: a conversation that cannot be read, a line that was not sent
and a run that was not stopped are three titles. A line that was not sent goes back to its field.

A notice of the desk (a command that failed, a file that did not open, an app that was not installed) has no
Details: its title says what did not happen, and its body is `failureNotice(error)`, or `whyOf(error, id)`
(`packages/runtime/src/gesture.ts`) for a command, which leaves out the command's own id. An agent that asked
for the same thing is answered with the error as it came.

## Words for an error's own text

What the kinds say, and what to aim for in a page's own words:

| Its own text | What happened | Why | What to do |
| --- | --- | --- | --- |
| `ENOSPC` | The file was not saved | The disk is full | Free some space, or save it somewhere else |
| `ECONNREFUSED` | Docker is not answering | Docker Desktop is closed or still starting | Open Docker Desktop, then try again |
| `ETIMEDOUT` | The page did not load | The server did not answer in 30 seconds | Check the connection, then try again |
| `EACCES` | The folder could not be opened | This app may not read Documents | Allow it in Permissions |
| `EBUSY`, `database is locked` | The routines could not be read | Another window is writing to them | Try again in a moment |
| `401`, `token_expired` | The mail was not sent | You were signed out | Sign in again and it goes out by itself |
| `409` | The schedule was not paused | It has already run | Refresh to see what changed |
| `429` | It cannot answer right now | Too many requests in one minute | It tries again by itself in 40 seconds |
| `500` | It was not saved | The server had a problem; it is not on this side | Try again in a while |
| `SyntaxError` | The settings file could not be read | Line 12 has no comma | Fix that line, or ask Eris to |

## Markup

```html
<section class="desk-error-panel" role="alert">
  <desk-icon class="desk-error-icon" name="alert" size="20"></desk-icon>
  <h2 class="desk-error-title">The file was not saved</h2>
  <p class="desk-error-cause">The disk has 120 MB left and the file needs 350 MB.</p>
  <p class="desk-error-fix">Free some space, or save it somewhere else. Your changes are still here.</p>
  <p class="desk-error-also">3 of 10 files were saved before it.</p>
  <div class="desk-error-actions">
    <button class="desk-btn desk-btn-primary" type="button">Save as…</button>
    <button class="desk-btn" type="button">Try again</button>
  </div>
  <details class="desk-error-details">
    <summary><desk-icon name="chevron-right" size="12"></desk-icon>Details</summary>
    <div class="desk-error-details-body">
      <dl class="desk-facts">
        <div class="desk-fact"><dt>Code</dt><dd>ENOSPC</dd></div>
        <div class="desk-fact"><dt>Time</dt><dd>14:02:31</dd></div>
        <div class="desk-fact"><dt>App</dt><dd>Notes 1.4.0</dd></div>
      </dl>
      <pre>write ENOSPC: no space left on device</pre>
      <div class="desk-error-details-foot">
        <button class="desk-btn desk-btn-quiet" type="button">Copy</button>
      </div>
    </div>
  </details>
</section>
```

One text, in a list or a narrow place. Why and what to do, when they are known, follow in the same line
(`<span class="desk-error-cause">` inside the title):

```html
<div class="desk-error-panel is-compact" data-tone="warning" role="status">
  <desk-icon class="desk-error-icon" name="alert"></desk-icon>
  <p class="desk-error-title">3 of 40 photos could not be read.</p>
  <div class="desk-error-actions"><button class="desk-btn" type="button">Show them</button></div>
</div>
```

In an app's status line, as `showStatus` draws it. With something to press, the close button is the last
in `.desk-error-actions`, so a narrow line takes them under the text together:

```html
<div class="desk-status-line" role="status" aria-live="off">
  <div class="desk-error-panel is-compact" role="alert">
    <desk-icon class="desk-error-icon" name="alert"></desk-icon>
    <p class="desk-error-title">The files were not copied. <span class="desk-error-cause">The disk is full.</span></p>
    <button class="desk-icon-btn desk-error-close" type="button" aria-label="Close"><desk-icon name="close" size="12"></desk-icon></button>
  </div>
</div>
```

Beside other things in the app's own foot, which has the edge and the room:

```html
<footer>
  <div class="desk-status-line is-inline" role="status">Saved budget.csv.</div>
  <output>Sum 1,240</output>
</footer>
```

In place of a whole page. It takes the same details and tones; the tone colours the icon alone, so a page
that waits to be allowed has a lock and `data-tone="attention"`:

```html
<main class="desk-error-page" role="alert">
  <desk-icon class="desk-error-icon" name="alert" size="20"></desk-icon>
  <h1 class="desk-error-title">Docker is not answering</h1>
  <p class="desk-error-cause">Docker Desktop is closed or still starting.</p>
  <p class="desk-error-fix">Open Docker Desktop, then try again.</p>
  <div class="desk-error-actions"><button class="desk-btn desk-btn-primary" type="button">Try again</button></div>
</main>
```

Under a field, which names the line it belongs to. `showFieldError(field, line, said)` says it there and
takes it back when the person writes in the field again:

```html
<label for="name">Name</label>
<input class="desk-field" id="name" value="Budget" aria-invalid="true" aria-describedby="name-error" />
<p class="desk-field-error" id="name-error"><desk-icon name="alert" size="12"></desk-icon>There is a project with this name. Choose another.</p>
```

`.desk-error` is the plain box older pages have: a sentence and a retry. Its words are plain text too. Move a
page to the panel when you change what it says.

## Not this

- The error's own text, a stack or a code as the title.
- "Something went wrong" or "Unknown error" with nothing after it.
- Blame ("You entered it wrong"). Say what to write.
- A failure that clears what the person wrote, or a page that still has something to show.
- Trying again in silence for ever. Say when the next try is, or let the person press.
