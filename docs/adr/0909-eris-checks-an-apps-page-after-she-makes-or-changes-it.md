---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# Eris checks an app's page after she makes or changes it

Amends [ADR 0807](0807-eris-makes-apps-and-sketches-with-the-desks-own-tools.md) (Eris makes apps
and sketches with the desk's own tools).

## Context and Problem Statement

Eris makes, sketches and changes apps (ADR 0807, ADR 0908) and says they are done once the window
opens. Whether the page works she never learns: a script that throws, a promise that fails, a fetch
the app scheme's security policy refuses (app pages have no network) or a page that draws nothing
all look the same to her as a page that works, and the person finds out. ADR 0061's start watch
hears an uncaught error only before the app SDK's `ready`, and only to count it toward quarantine.
How does she learn what went wrong in a page she made, without a new permission, and without
trying to fix it forever?

## Decision Drivers

* She hears what went wrong in the words the browser gave, soon enough to fix it in the same turn
* Waiting is bounded, and a page that says nothing is no failure
* Fixing is bounded; past it, the person is told plainly
* No new permission and no change to the bridge; only her `local.` apps

## Considered Options

* A check script at the top of every page she makes, reporting to the desk as the SDK does
* Reading the page's console through the shell (DevTools)
* Extending the app SDK's start watch to keep errors after `ready`

## Decision Outcome

Chosen option: "A check script at the top of every page she makes, reporting to the desk as the SDK
does".

* **The page checks itself.** Every page she makes (`eris-make/page.ts`) starts its head, after
  the charset, with a classic script (`eris-make/check-page.ts`) that hears what goes wrong in
  everything after it: uncaught errors (with file and line), unhandled rejections, and what the
  security policy refused (`securitypolicyviolation`: what, and which rule). Once, a second after
  the page loaded, it posts `{ type: "desk:check", problems, blank }` to its parent: at most ten
  problems of at most 300 characters. Blank means no text and nothing drawn in the body (no image,
  canvas, SVG, video, form control, element with a role or custom element). What goes wrong later
  is the app's own business, as with ADR 0061.
* **The desk hears it as it hears `desk:ready`.** The app host takes a report of that shape from a
  frame it holds, under the frame's app (`apps-checks.ts`), and hands it to listeners
  (`runtime.apps.onCheck`). In the shell the page's `parent` is the desk's relay (ADR 0160), so the
  check needs no permission and no shell change.
* **Her tools wait for it.** `desk.eris.app.make`, `desk.eris.sketch` and `desk.eris.app.edit`
  (edits and restore) listen once the new files are saved and, if the window opened, wait at most
  five seconds. Their result carries `check`: `{ checked: true, ok: true }`; or the problems, whether
  the page is blank, the tries left and what to do next (read it, change the version read); or
  `{ checked: false, why }` when the window did not open or the page did not report (one made before
  this change, or one she wrote without the check). Undo of a change opens no window and waits for
  nothing.
* **Two fixes.** The third report with problems for the same app within ten minutes tells her to
  stop changing it and tell the person plainly, in their language, what does not work. A clean
  report, or ten minutes without a report of problems, starts the count again. Nothing is refused:
  the person may ask for another change. The tool descriptions say so.

### Consequences

* Good, because she fixes a broken page before the person sees it, or says plainly that she could
  not.
* Good, because nothing new is granted: the report travels the way the SDK's start already does.
* Bad, because a make or a change takes up to five seconds longer while the desk waits.
* Bad, because a page could post a false report; it is her own page, and the report reaches her as
  data, capped.
* Neutral: an error from a resource that failed to load (an image) is not reported; nor is an app
  made before this change until she saves it again.

## Pros and Cons of the Options

### Reading the page's console through the shell (DevTools)

* Good, because it hears every message, from any page.
* Bad, because it ties her tools to the CEF shell, needs the shell to watch every app surface's
  console, and the runtime e2e has no shell.

### Extending the app SDK's start watch to keep errors after `ready`

* Good, because every app using the SDK would report.
* Bad, because it changes what every app's page posts, for a check only her apps need, and a
  security policy refusal is no error event.

## More Information

Issue #1937. Tests: `packages/runtime/src/eris-make/check-page.test.ts` (the script in a page),
`packages/runtime/src/eris-make/check.test.ts` (her tools wait and count),
`packages/runtime/src/apps-checks.test.ts` (the desk takes a report from a frame it holds) and
`packages/runtime/src/eris-make/model.test.ts` (every page runs the check first).
