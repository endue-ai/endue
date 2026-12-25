---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# The person's line carries the app in front

Amended by [ADR 1010](1010-an-app-that-shows-nothing-is-not-the-one-in-front.md): an app that has the
keys and shows nothing is passed over for the one whose menu bar is there.

## Context and Problem Statement

A turn tells the brain the time, the desk's windows and the recent commands (`WorkingContext`,
`BrainDesk`, ADR 0109, ADR 0124), and every brain's prompt reads "this" as a desk window. A
person who says "summarize this" over a browser page, "answer this mail" over Mail or "what is
this error" over a terminal gets a question back, or a screenshot read by a model, which is slow
and loses the text. How does Eris know what the person looks at in any app, without watching the
screen and without handing a password to a brain?

## Decision Drivers

* "this", "here" and "이거" mean what the person looks at, in any app, at once
* Text first: the selection, the page's address, the window's title; a picture only when there is
  no text
* Nothing from password boxes or password managers, a switch that turns it off, a list of apps kept
  out, nothing kept
* Every brain gets the same words, with no change to `specs/brain`

## Considered Options

* Read the app in front with each line the person says, as part of the desk's words
* A `WorkingContext.front` field in `specs/brain`
* A tool Eris calls when she needs it (`computer.see`, a screenshot)
* Watch the screen all the time

## Decision Outcome

Chosen option: "Read the app in front with each line the person says", because it gives every
brain the words at no extra round trip and stays on this computer until the turn leaves.

* desk-computer gains `Computer::front(pid)` and `front::Front` (window title, selection, page
  URL, document, whether the focused field is secure). macOS reads it over AX: `AXFocusedWindow`
  and its `AXTitle` and `AXDocument`, the focused element's `AXSelectedText` unless it is an
  `AXSecureTextField`, and the `AXURL` of the web area the focus is in, else the window's first
  within 12 levels and 200 elements, each message under a 0.5 s timeout. The default reads the
  window list, which gives the title only; that is what Windows and Linux have for now.
* The core (`eris_front.rs`) reads the frontmost app when a line comes with the desk. When the
  desk itself is in front, the first normal window on screen that is not the desk's names the app
  behind it, and the desk's own rule for "this" stands.
* Like an attachment (ADR 0485), the person's line hands it over: no `computer:see` grant is asked.
  `desk.eris.context` (on by default) and `desk.eris.context-skip` (bundle ids or names) bound it,
  in Settings › Eris voice, and a built-in list of password managers and keychains is never read.
* Limits: title 200 characters, selection 4,000, address 500. Only http(s) pages, without query
  or fragment (where tokens live); a document gives its file name, never its folder. The selected
  text goes as lines that start with `| `, data and not the person's words. A read that fails, is
  slow or answers `unsupported` leaves the part out and the turn goes on.
* The words go first in the desk's text, with their own share beside its budget (ADR 0124), and
  their header replaces the desk's rule: "this" is what the app in front shows, its selection
  first, then its page or window, unless the line names a desk window. The local brains' prompt
  (`claude_prompt.rs`) says the same, and asks for a screenshot only when the lines give no text.
  endue AI gets the same desk text.

### Consequences

* Good, because "이거 요약해" works over any app that exposes AX text, with no picture and no
  extra step, and every brain reads it the same way.
* Good, because nothing is stored: the words live in the turn's message only.
* Bad, because what is in front reaches the brain with every line by default; the switch and the
  skip list are the person's control, and the turn goes to the brain they chose.
* Bad, because apps that expose little AX (some Electron apps, Chrome until its accessibility is
  on) give only a name and a title, and Windows and Linux give a title only until their drivers
  read more.
* Bad, because the read waits on the app in front: at most about half a second per message for an
  app that does not answer.

## More Information

Issue #1272 (JV-03), part of epic #1289. Routine runs and `endue ask` carry no desk, so no
front part. Pointing at something while speaking (JV-12) builds on this read.
