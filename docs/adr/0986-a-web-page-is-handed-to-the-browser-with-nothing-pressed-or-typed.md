---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# A web page is handed to the browser, with nothing pressed or typed

Builds on [ADR 0477](0477-eris-opens-documents-never-programs.md) (a document opens in its app),
[ADR 0974](0974-eris-does-small-things-without-asking.md) (a page costs nothing) and
[ADR 0976](0976-several-steps-in-an-app-go-in-one-call-each-found-by-its-words.md) (several steps in one call).

## Context and Problem Statement

"크롬에서 네이버 열어 줘" is as common an ask as there is. Eris had one way to do it in a browser of the person's:
the verb `go` (ADR 0475), which presses ⌘L, types the address and presses Return. The browser has to run and to
come in front, the act waits until the person's hands rest, a word they type meanwhile lands in the address, and the
page they were reading is gone from its tab. What comes after, "…열고 로그인 눌러 줘", took another answer of the
brain, some 4.4 seconds, because nothing else told her that the page had come.

How does a page open at once, beside what the person has open, and how do the next steps go on in it?

## Decision Drivers

* One act, and no key: nothing to wait for, nothing that can go astray
* What the person has open stays
* Only the web's own addresses: an address may also run a script, open a file or hide where it leads
* The person sees the address and the browser wherever they are asked at all

## Considered Options

* Hand the address to the browser through the system, as a link pressed in another app does
* The verb `go`, after a new tab
* Each browser's own scripting (`make new tab`)
* `shell.open`, which opens a link in the default browser

## Decision Outcome

Chosen option: "hand the address to the browser through the system", as `computer.pages.open`. A new tab first is
four chords and a line typed where there was one of each. Scripting is another permission for each browser, and
another dictionary. `shell.open` names no browser, and is no act on the computer: the apps the person lets her
use, "멈춰" and the record would not hold for it.

* **Only a page's address goes** (`desk_computer::visit::check_page`): http or https, a site, no name or password
  before it, no space, no backslash and no character that does not show. It is checked before anyone is asked, and
  again just before the system is.
* **The browser is found first.** It is the one named, where the system counts it among the apps that open web
  pages, else the person's default one. So a card reads `open "https://…" in Google Chrome`, and the act needs
  `computer:control` for that app. No page goes to an app that is no browser.
* **The system opens it** (`openURLs:withApplicationAtURL:`): the page comes in a tab of its own, and a closed
  browser starts. No event is sent, so the act does not wait for the person's hands.
* **`endue.computer.open` takes `url`**, with or without `app`. An address said short ("korail.com") gets its scheme
  there, and letters that an address cannot hold are written as the web writes them. A closed app is found by its
  name, for a document too.
* **A step opens a page as it opens an app**: `{ open: "https://…" }`, in the browser the steps are in, else in the
  default one. The next step waits until the window is called something else, for the page before it may well have
  a button of the same name. So "open the page and press Log in" is one answer of the brain.

### Consequences

* Good, because a page is one act of the system, at any moment, and nothing the person had is lost.
* Good, because a page and what is done in it are one call, whose answer shows the page.
* Bad, because every page leaves a tab. To go on in the tab in front there is still the verb `go`.
* Bad, because the wait goes by the window's name: a page called just like the one before it is waited for 2.5 s.
* Bad, because Linux and Windows answer `unsupported` until their drivers learn it, as for documents. There the
  verb `go` is the way.
* Neutral, because where the page lands is the browser's affair: its last window, its own profile, or, in Arc, a
  small window for links from outside.

### Confirmation

`crates/desk-computer/src/visit.rs` (what is an address), `crates/desk-core/tests/computer/open_page.rs` (which
browser, whose scope, what is refused before any card, what the card says, none for Eris),
`apps/computer/tests/open.test.ts` (the browser by its name, addresses as people say them),
`apps/computer/tests/steps.test.ts` (a page among the steps: past the page before it, a closed browser, an app that
opens none, a window that keeps its name).
