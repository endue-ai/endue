---
status: accepted
date: 2026-12-17
decision-makers: Team endue
---

# The Terminal's pane keys are its own, not the desk's

## Context and Problem Statement

The Terminal moves the focus to the pane beside with Mod, Shift and an arrow
(`endue.terminal.focus-pane`, issue 315). It bound those keys in its manifest, and an app's keys are
the desk's, heard in every window and asked before the page (ADR 0118, ADR 0150). In every other
text field the same keys select: ⇧⌘← and ⇧⌘→ to the line's ends and ⇧⌘↑ and ⇧⌘↓ to the text's on
macOS, Control+Shift+← a word elsewhere. So in any app's field these keys never selected anything.
They ran the Terminal's command, which woke the Terminal and opened its window over the field
(ADR 0456). The app e2e editing checks met it (#1585).
Where do the pane keys belong?

## Decision Drivers

* The text editing keys work in every field of every app
* The pane keys still work in the Terminal, as people know them
* No new keymap concept for one app

## Considered Options

* The Terminal's page handles the keys itself, and its manifest binds them no more
* Other keys for the panes (⌥⌘ and an arrow is the buffers', ⌃⌘ and an arrow the desktops')
* Keys an app binds for its own windows only, a new field in the manifest's `keys`

## Decision Outcome

Chosen option: "the Terminal's page handles the keys itself", because the panes are the terminal's
own, the keys stay what people know, and no other app or spec changes.

* `apps/terminal/ui/keys.js` names them (`PANE_KEYS`): pressed in a terminal, they move the focus
  to the pane beside, and neither the shell nor the page gets them. They are no longer in
  `DESK_KEYS`, and `app.json` binds no key a text field selects with; `manifest.test.ts` keeps it so.
* `endue.terminal.focus-pane` stays a command: the palette, an agent and a personal binding reach it.
* A person who lists the keys in `endue.terminal.keys-to-desk` hands them to the desk again.

### Consequences

* Good, because ⇧⌘ and an arrow select in every field again, and no key opens the Terminal from
  another app.
* Bad, because the pane keys work only while a terminal has the keys, which is where the panes are.

## More Information

Issue #1585. Tests: `apps/terminal/tests/keys.test.ts`, `panes.test.ts`, `manifest.test.ts`, and the
app e2e `e2e/specs/editing.spec.ts`.
