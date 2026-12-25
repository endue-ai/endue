---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Eris's conversations window is a tab of her app, and both her faces read the core's store

## Context and Problem Statement

The core keeps every conversation with Eris (ADR 0506), but nothing showed them: the Eris app
kept its last 50 messages in its frame's state and published its own exchanges to the palette,
and the shell's Eris kept her last 12 lines for "Show what Eris said". Each face showed a
different history, and none could find, go on in, export or delete a past conversation (#1156,
ED-21b). Eris works by voice ("Hey Eris"), the hold shortcut and the desk's talk line, so the
window that lists her conversations must not become a second chat. Where does the window live, and
what does each face read?

## Decision Drivers

* One history: what the person said anywhere is what every face of hers shows
* The window is for finding and choosing, not for talking: it has no field to type to her in
* No change to the bridge's contracts (`specs/`): the core's methods already answer everything
* The retention the person sets in Settings › Apps holds, though app settings stay in the runtime
  (ADR 0127) and never reach the core

## Considered Options

* A second tab, Conversations, in the Eris app, beside Now
* A window of its own (a second app or a second surface of the Eris app)
* The shell's Eris lists the conversations in her card

## Decision Outcome

Chosen option: "a second tab in the Eris app", because the SDK does not tell a page which of its
surfaces it is, a second app would need the same grants twice, and her card is a sentence under
her, not a list.

* **The window.** Conversations lists them newest first, titled from their first line, with a
  search over titles and lines; one opened shows its lines and steps. Continue makes it the current
  one (`brain.conversations.resume`), so her next line, wherever it is said, goes on in it; New
  starts one; Export writes Markdown or JSON where the person picks (`dialog.save` grants that one
  file, ADR 0260, so the manifest declares `fs:write` over `/**`); Delete asks first. It reads the
  store again when it shows, when the page comes back in sight and after each act, not on a timer.
* **One history.** The Now tab shows the current conversation as the core keeps it, after a reload
  too, and keeps nothing in the frame's state; it drops what earlier versions kept there. The app
  publishes no palette documents: the core's index finds conversations (ADR 0506), and the app
  clears what it once published. `endue.eris.conversations` (`{ conversation: id | "current" }`)
  replaces `endue.eris.search-open`.
* **Show what Eris said.** The shell's Eris keeps no lines: `desk.eris.said` opens the Eris app at
  the current conversation. Without the Eris app her card says where the conversations are.
* **Retention.** The setting is declared by its full name, `endue.eris.conversations.keep-days`,
  so Settings › Apps shows it (an app's keys start with its id); the core's own reading of it is
  unchanged. A value set in Settings › Apps reaches only the app, so the app deletes through the
  core what was last changed before it, each time it lists.

### Consequences

* Good, because the window, the Now tab, the palette and Knowledge all show the core's record.
* Good, because nothing in the window competes with her voice and the talk line.
* Bad, because a hands-free line's result (a command run by voice, not a brain turn) is no longer
  brought back by "Show what Eris said": only brain turns are in the store.
* Bad, because retention set in Settings › Apps applies only when the Eris app lists conversations,
  not while it is closed.
* Bad, because the desk sends an app only its own turns' events, so an open window learns of a
  turn said elsewhere only when it reads the store again.

### Confirmation

`apps/eris/tests/conversations.test.ts`, `history.test.ts` and `retention.test.ts` (the window over
a fake core), `packages/runtime/src/eris/said-history.test.ts` (Show what Eris said),
`packages/runtime/e2e/eris-conversations.spec.ts` (the window on the browser stub) and
`e2e/specs/eris-conversations.spec.ts` (a conversation outlives a relaunch in the CEF desk).

## More Information

ADR 0506 (the core keeps the conversations), ADR 0127 (app settings in the runtime), ADR 0260
(`dialog.save`), issue #1156.
