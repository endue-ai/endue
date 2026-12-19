---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# A Mac window kept on the desk is a picture, and a press puts the real one in its place

Builds on [ADR 0822](0822-the-macs-windows-are-live-cards-and-a-press-brings-the-real-one.md) (the
Mac's windows as live cards, `raise`), [ADR 0212](0212-a-file-opener-opens-each-file-in-a-window-of-its-own.md)
(an app's windows by instance key) and
[ADR 0269](0269-agents-control-every-window-in-pixels-through-desk-commands.md) (windows moved and sized in CSS
pixels).

## Context and Problem Statement

The second step the person chose: a Mac window that lives inside the desk's canvas as a live picture,
among the desk's own windows, on islands and on the map, and that becomes the real window when
pressed: the real window comes up at exactly the picture's place and size, and a click anywhere else
brings the desk, and so the picture, back. macOS can't put another app's window inside the canvas,
so the picture is a window of the desk and the real window is moved over it. For that, something has
to say where on the Mac's screen, in points, a window of the desk is drawn. The desk knows where a
window's page is on its own page, in CSS pixels at its zoom and pan; the core knows where the desk's
own OS window is on the screen. Neither alone knows both.

## Decision Drivers

* The real window must land on the picture, not near it, at any zoom or pan of the desk.
* An app may learn where its own windows are, not where every window is.
* No change to the compositor or the window manager (their motion gate needs a Mac run).
* A picture window is an ordinary window of the desk: it closes, moves, tabs, goes on an island and
  comes back after a restart like any other.

## Considered Options

* The core works it out from the window manager's frames and the OS window: the shell holds both,
  but the frames move every animation frame and the shell would grow a new route per question.
* The page asks the desk where it is drawn and maps that to the screen itself: a runtime command
  `desk.windows.body` answers the window's page box on the desk's page, and the page reads the desk's
  own OS window from `computer.windows` (marked `desk: true`).
* A pinned OS-level overlay window per picture: a second window of the desk's process outside the
  canvas, which leaves the islands and the map.

## Decision Outcome

Chosen option: "the page asks the desk", because it needs one small runtime command and no shell or
compositor change, and the mapping is plain arithmetic the app can test.

`desk.windows.body {window?, sight?}` answers `{window, x, y, w, h, page: {w, h}, zoom}`: the box the
window's page is drawn in, in CSS pixels of the desk's page, and the page's size. With `sight` it
first glides the desk to 100% and brings the window into sight, as a press on a zoomed-out desk
should. An app may ask only for its own windows (`appOf(window) === caller`); a window popped out
into an OS window of its own, or on another desktop, is refused.

The page maps a box to the screen with the desk's largest normal OS window on screen: one CSS pixel
is `bounds.width / page.w` points, and the page sits at the bottom of that window, under its title
bar. A picture is drawn "contain" in its box, so the real window gets the picture's own drawn rect.

A picture window is another window of `endue.mac-windows` (`desk.apps.open {another: true}`). A
card's "Keep on the desk" queues the window in the app's setting `opening`; the new window takes the
oldest queued entry (entries older than a minute are dropped) and keeps it under its instance key in
`pictures`, finding its Mac window again by id, then by app and title once the app restarted. On its
first open the window takes the Mac window's size at the screen's points (no more than 90% of the
page). The picture is taken every 250 ms while the page is seen, at the page's own device pixels, at
most 1600 wide. A press: `desk.windows.body` with `sight`, then `restore` if the window is away,
`frame` to the picture's rect, and `raise`. A window that can't be resized still comes in front, and
the page says it kept its size.

### Consequences

* Good, because the picture is a real window of the desk: islands, the map, tabs, tidy and restart
  all work on it without knowing it is a picture.
* Good, because `desk.windows.body` is general: any app that needs its own place on the screen can
  ask.
* Bad, because the mapping assumes the desk's page fills its OS window's width; a desk in macOS
  native full screen sits on its own Space, so a raise switches Spaces there.
* Bad, because the picture is a few frames a second and macOS stops painting some covered windows
  (browsers, WebKit), so a picture can freeze until the window is seen again.
* Bad, because a picture window that is closed leaves its entry in `pictures` until the key is used
  again (at most 32 are kept).

## More Information

* `packages/runtime/src/arrange/body.ts`, `apps/mac-windows/ui/picture.js`,
  `apps/mac-windows/ui/screen.js`
