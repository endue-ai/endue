---
status: accepted
date: 2026-12-22
decision-makers: Team endue
---

# How Eris sees the screen: numbers on it, close-ups, its text, and places from 0 to 1000

Extends [ADR 0466](0466-eris-sees-the-pictures-she-takes.md) (a command's picture reaches the brain).

## Context and Problem Statement

A look was one picture of the main display, at most 1280 by 800, and a list of controls with nothing to tie a
line of the list to a place on the picture. The model worked out screen points itself, across a picture's
scale, a display's origin and the pixel ratio, and missed. Small text could not be read, a window on the
second display could not be seen at all, an Electron app showed no controls, and an app that draws itself
(a remote desktop, a game) was a picture and nothing else. A turn kept its newest four pictures, whatever their
size. How does she see enough to act right without a turn's pictures growing past what a model takes?

## Decision Drivers

* The model says which thing it means; code works out where that is.
* What is on the screen is read on this computer; no text recognition service, no script run in a page.
* A turn stays within a budget the model can take, and says what it has let go of.

## Considered Options

* Marks on the picture, a scale of its own for places, close-ups, and on-device text recognition (chosen).
* Larger pictures.
* A browser extension or scripts in the page for the web, accessibility for the rest.

## Decision Outcome

Chosen: the first, because each part answers one thing the model could not do.

* **Numbers.** `look` draws a number at up to 48 controls and lists them by it; `click { n: 12 }` presses that one.
  They belong to the newest picture alone and go on from it, so a number of an older one leads nowhere. A control
  is what offers a press or a choice, or is a button, a link or a field by its role: in a page every line of text
  offers a menu, so a menu alone gets no number, nor do the words and pictures inside a link.
* **Places** in Eris's tools are 0 to 1000 across and down the newest picture. The app turns them into points,
  whichever display, window or close-up it shows.
* **What is pictured** is the display the front app's window is on; she can name another. An app behind is
  pictured through its own window.
* **Close-ups** (`zoom`, three in a row at most) come from the screen's own pixels, at most 4 pixels a point.
* **Text recognition** (`read`) is the Mac's own (Vision), for an app that tells accessibility nothing, with each
  line's place. Windows and Linux answer `unsupported`. Where no app tells its controls at all, a look still gives
  the picture and says to go by it.
* **Chromium and Electron apps** are asked once for each run to tell accessibility their page. A control's state
  comes along (`checked`, `expanded`, `selected`, a placeholder).
* **A page's text** (`computer.page`) is read from the accessibility tree of any browser, its main part first,
  with no script run: 20 000 characters, the address without its query or fragment, none of it kept in memory.
  Open tabs are listed by title and address; private windows are counted and never named.
* **A turn's pictures** share a budget: four whole screens' worth, a close-up counting for its part, twelve at most,
  8 MiB. One that gives way leaves its line ("picture 2, Safari …"). Once a conversation the desk keeps for a model
  holds more than eight looks, all but the newest four go as that line, together and for good: what the model was
  sent stays the same in between, so Claude Code is not started anew at every look (ADR 0486).
* **What a request saw is its own**: two requests going on at once do not press on each other's pictures.

### Consequences

* Good, because a place no longer depends on the model's arithmetic, and a label it cannot read can be looked at
  closely instead of guessed.
* Good, because three close-ups cost about what one more screen did.
* Bad, because a number covers a corner of its control, and a crowded window has more than 48.
* Bad, because asking a browser for its page the way VoiceOver does turns off some of its animations until it is
  opened again. It is asked only when the page is missing.
* Bad, because text recognition finds words, not buttons: what can be pressed is still a guess there.

### Confirmation

`crates/desk-core/tests/computer/reading.rs` and `page.rs`, `crates/desk-computer/src/picture.rs`,
`crates/desk-core/tests/eris_images.rs`, `apps/computer/tests/{looking,seen,pictures,reading}.test.ts`; close-ups and
places on a real screen in the practice window. Vision, the wake of Chromium apps and the tab lists of browsers other
than Safari and Chrome have not been tried on a Mac yet.

## Pros and Cons of the Options

### Larger pictures

* Good, because nothing new is needed.
* Bad, because a model scales them down again, and each costs as much as several close-ups.

### Scripts in the page

* Good, because a page's own structure is exact.
* Bad, because it needs a permission of its own in each browser, works in none but browsers, and lets a page's own
  code answer.

## More Information

#1094. Marks and the 0 to 1000 scale are opensky's way too (MIT, `app/controls/numbers.js`, `app/zoom.js`).
