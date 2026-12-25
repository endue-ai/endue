---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# The design system words a failure and draws its panel

Extends [ADR 0943](0943-a-page-people-work-in-and-an-error-they-can-read-are-the-kits.md), which gave an
error its look and its order.

## Context and Problem Statement

A sheet cannot decide what a page says. About twenty apps put a caught error on the page, each in its own
way: the error's own text as the whole message ("fs.write: io_error: ENOSPC"), the same text inside a
sentence, or a sentence that lost the text for good. To move them to the panel each would need to tell a
full disk from a closed service, say it in six languages, put the raw text behind Details without a home
folder's path in it, and keep the panel from being announced again at every refresh. Who does that?

## Decision Drivers

* The same failure reads the same in every app, in each language the desk speaks
* A page still says what happened itself: only it knows what the person was doing
* The error's own text stays available, to copy and to pass on, without a path that names the person or a
  secret
* Apps are plain JavaScript pages without a build, and Eris makes more of them

## Considered Options

* A module of `@endue-ai/ui`: the error's kind, the words for it, and a function that draws the panel
* A custom element, `<desk-error>`, with the parts as attributes and slots
* The bridge sends worded errors
* Markup in the guide, and each app words its own

## Decision Outcome

Chosen option: "a module of `@endue-ai/ui`", because the kind and its words are the same for all apps, and
a function takes nodes, buttons and an error object, which attributes do not.

* **Three steps, each usable alone.** `failureKind(error)` tells nineteen kinds apart, by the bridge's
  code, then an HTTP status, then what a system's own text gives away. `failureWords(error, language)` is
  why and what to do for that kind. `errorPanel(doc, panel)` and `showError(host, panel)` draw the kit's
  panel.
* **The page says what happened, the kind says the rest.** `{ title, error }` is the usual call. A page that
  knows more gives `cause` and `fix`, and then nothing is added. A failure a page has as one worded text
  (`{ text }`) is split at its first sentence, and the error's own words in it move to Details.
* **Details keep what a report needs**: the code, the time, the facts a page adds and the error's own text,
  with a button that copies them. `shareable()` takes out the home folder and what follows a secret's name.
* **What waits for the person is no failure.** A permission not given yet and a sign-in that ended are drawn
  with `attention` and a lock.
* **`showError` may be called at every draw.** The same failure leaves the panel, its open Details and the
  button in focus as they are, so a screen reader hears it once.
* **An error toast** (`<desk-toast tone="error">`) keeps its words in the toast's own colour, with an icon
  and the edge in `danger`.
* **The words are the design system's**, in `packages/ui/src/failure/messages/`, in the six languages; a page
  is worded in the language its `<html lang>` names, which the SDK sets.

### Consequences

* Good, because an app needs one call instead of a class, a sentence and a retry button of its own.
* Good, because a kind learned once (a new code, a system's text) reaches every app.
* Good, because a raw text can no longer be the first thing a person reads.
* Bad, because `ui.js` carries the words of six languages, about 5 kB compressed.
* Bad, because telling a kind from a system's text is a guess: one it does not know is "The reason is not
  known", with the text in Details.
* Bad, because an app from the market that uses it needs a desk that has it.

### Confirmation

`packages/ui/src/failure/*.test.ts` (kinds, the six languages, splitting, what Details leave out, drawing
again), `packages/runtime/e2e/look-errors.spec.ts` (apps with a host that fails, in both schemes) and
`look-errors-windows.spec.ts` (the desk's own windows with a bridge that refuses).

## Pros and Cons of the Other Options

### `<desk-error>`

* Good, because the markup is short.
* Bad, because buttons, rich words and an error object do not fit attributes, and the first paint waits for
  the definition.

### The bridge sends worded errors

* Good, because no page could show a raw text.
* Bad, because the bridge does not know the person's language or what the page was doing, and an app's own
  failures do not pass it.

### Each app words its own

* Good, because nothing is shared that an app must wait for.
* Bad, because it is what there was: the same disk full in twenty wordings, most of them raw.

## More Information

`docs/design/errors.md` has the calls and when to use which. The desk's own windows draw the panel through
`packages/runtime/src/failure/`.
