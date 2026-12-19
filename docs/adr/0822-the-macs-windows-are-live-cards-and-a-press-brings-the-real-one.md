---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# The Mac's windows are live cards on the desk, and a press brings the real one

Builds on [ADR 0205](0205-the-desk-keeps-its-screen-and-its-windows-move-out-to-the-os-and-back.md)
(on macOS and Windows the OS's apps stay outside the canvas, reached by computer use) and
[ADR 0476](0476-eris-moves-other-apps-windows-by-id.md) (acts on another app's window by its id).

## Context and Problem Statement

The person wants the Mac's real apps to be inside the desk, or to feel so. macOS has no public way to
put another app's window inside your own: a window belongs to its process and the window server.
What the desk can do is read every window (`computer.windows`), take a picture of one
(`computer.screenshot`, ScreenCaptureKit) and act on it over Accessibility (`computer.windows.act`).
Of four ways drawn as moving mockups (a mirrored live window, a picture that becomes the real window
when pressed, app content brought in by scripts, and cards for the windows outside), the person chose
to start with the cards and go on to the picture window. How does a card bring the real window
forward, and how does a list of the person's windows leave out the desk's own?

## Decision Drivers

* A press must bring exactly the pressed window over the desk, as a click on it would, not every
  window of its app.
* No private interface, no injected events: Accessibility and NSRunningApplication only.
* An app's list of "the person's windows" must not show the desk itself, whatever the desk's bundle
  id is (a development build has none).
* Pictures cost: they are taken only while the page is seen, one window at a time.

## Considered Options

* `computer.apps.activate` on the window's app: brings every window of the app forward.
* A synthetic click on the window's title bar: covered windows can't be clicked, and it moves the
  pointer.
* A new act `raise` on `computer.windows.act`: `AXRaise` on the window, `AXMain`, then the app
  activated without its other windows.

## Decision Outcome

Chosen option: "a new act `raise`", because it is the window-level act macOS offers for exactly this
and it fits the act API agents already use. A minimised window comes back from the Dock first. For an
agent it passes under the app's allowance like any other act but close.

`ComputerWindow` gains an optional `desk: true`, set by the core for windows of its own process, so
an app filters the desk out without knowing its bundle id.

The cards are a built-in app, `endue.mac-windows`, in the community format: one card per normal
window (layer 0, at least 120×80 points, on screen or away with a title), grouped by app in the order
last used. The list is read every 2 s and one window is pictured every 250 ms in turn (480×360 at
most); a window in the Dock is pictured once. Places are kept in the app's setting `places` and put
back by app and title, then by app alone.

### Consequences

* Good, because a press puts the real window, fully usable, over the desk, and a click on the desk
  brings the desk back, with nothing to learn.
* Good, because the next step, a picture window inside the canvas that becomes the real window when
  pressed, reuses `raise`, the pictures and the frame act.
* Bad, because the pictures are a few frames a second, not video: enough to recognise a window, not
  to watch one. A ScreenCaptureKit stream would be the follow-up if that matters.
* Bad, because it needs both Screen Recording (pictures, titles) and Accessibility (the press), and
  macOS asks again for Screen Recording from time to time.
* Bad, because only macOS raises for now; elsewhere `raise` answers unsupported.

## More Information

* [Issue #1728](https://github.com/endue-ai/endue/issues/1728)
* `apps/mac-windows/README.md`, `specs/bridge/v0/computer.schema.json`
