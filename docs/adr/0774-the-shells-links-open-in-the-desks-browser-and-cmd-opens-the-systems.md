---
status: accepted
date: 2026-12-16
decision-makers: Team endue
---

Amends ADR 0223 (endue.ai's pages in a desk window) and ADR 0129, ADR 0409, ADR 0758 (where an
endue agent's row and "Open conversation" go).

# The shell's links open in the desk's Browser, ⌘ opens the system's, and a conversation opens in its agent's window

## Context and Problem Statement

The shell's buttons that open a web page (an agent's page and Studio sections, its outputs and
routines, its page on endue.live, "Open on endue.ai" in an agent's window, and "Open conversation"
on Eris's card, her task panel, her helpers and an agent's answer bubble) all handed the page to the
system browser (`studio.open`, ADR 0747). Only New agent's fallback showed its page in the desk's own
Browser (`showOnDesk`, ADR 0223). The person asked that such buttons open in endue's built-in
browser, that only a Command-click open the default browser, and that Eris's "Open conversation"
open in the agent's page on the desk instead.

## Decision Drivers

* The person stays in the desk; leaving it is a choice they make with a key they already know
* One rule for every link button of the shell, not one per button
* An endue agent's conversation already has a home on the desk: its window (ADR 0411)
* Nothing but endue.ai's and endue.live's own pages is ever shown, as before

## Considered Options

* Plain press in the desk's Browser, ⌘ (Ctrl off a Mac) in the system browser; a conversation in
  its agent's window
* Every link in the Browser, with no way to the system browser
* A setting for where links open
* The system browser, as it was

## Decision Outcome

Chosen option: "plain press in the desk's Browser, ⌘ in the system browser; a conversation in its
agent's window", because it is what the person asked and it keeps the system browser one key away.

* **Links** (`system/endue-open.ts`, `openPage`): a press without the key shows the page in the
  Browser (`showOnDesk`, which falls back to the system browser where the desk has no Browser);
  with ⌘ on a Mac, or Ctrl elsewhere (`ctx.platform`, as the sweep reads it), the page opens in the
  system browser (`openOnWeb`). A link opened by a command, with no press, shows in the desk.
  `showOnDesk` now takes endue.live's pages too.
* **Conversations** (`openTalk`): "Open conversation" and a press on an endue agent's row open the
  agent's window, on the conversation the work or the answer named (`https://endue.ai/agents/<id>/
  conversations/<id>`, `conversationAt`), on its Home; without one, the window opens as it does.
  The window takes the ask from `endue.asked` (`thread/opening.ts`) as the person's own choice, so
  a later read does not move it. A conversation no window shows (a space's, an agent the desk does
  not list, a host without `studio.thread`) shows in the Browser. ⌘ opens its page in the system
  browser.
* Apps' own links (`shell.open` from an app's page) are unchanged.

### Consequences

* Good, because every link of the shell now behaves the same, and the desk is where the person is
* Good, because Eris's hand-offs lead to the agent's conversation in the desk, where the person can
  answer it
* Bad, because endue.ai in the Browser asks for its own sign-in until the desk signs it in (a
  separate decision, with endue ID)
* Bad, because the Browser is one window: a second page replaces the first (ADR 0223)
* Bad, because a press with Ctrl on a Mac or ⌘ elsewhere does nothing special, which a person used
  to the other platform may not expect

## More Information

`packages/runtime/src/system/endue-open.test.ts`, `surface/endue/windows.test.ts`,
`eris/turn.test.ts`, `packages/runtime/e2e/endue-links.spec.ts`.
