---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Her light takes hold of a window and goes along with it

Amends [ADR 0925](0925-her-hand-is-a-small-round-light-in-the-arrows-place.md) (an act on a window or an app
has no place) and
[ADR 0953](0953-her-light-and-threads-move-outside-the-desk-where-her-work-shows-rich.md) (the light's look).

## Context and Problem Statement

Her light stands where she clicks and writes. Moving a window, closing or minimising it, opening an app and
doing one of an app's verbs had no place on the screen, and neither had keys sent to an app that tells no
focused field, as a browser's page often does not. So the light was missing exactly when the largest things on
the screen moved: a window jumped to the other half of the display and nothing showed whose hand it was. What
does her light do on a window? And the light itself was a disc with a hairline round it, where the light chosen
for it is a small soft one with no edge.

## Decision Drivers

* The person sees which window she takes, and where it went
* The light is where a hand would do it, never over nothing and never on another window
* No step waits longer than it does now, and nothing new is watched once a window stands still
* No new permission, and nothing is sent to an app for the light's sake
* Soft on a dark page as in the picture it is drawn after, and still seen on a white one

## Considered Options

* The light takes a window as a hand does and goes along with it
* The light runs round the window's frame
* The act is played out with the pointer: she drags the title bar

## Decision Outcome

Chosen option: "as a hand does". A light round the frame is what her threads' rim already is (ADR 0790), and
says that she works there, not what she does. A real drag takes the person's pointer, is slower, and lands
where the app and the system's snapping let it.

* **On a window.** Closing, minimising and full screen press the button in the title bar that does it; the
  driver says where that is (`Computer::window_button`; on macOS the window's own `AXCloseButton`,
  `AXMinimizeButton` and `AXFullScreenButton`). Every other act, and a window that tells no such button, is
  taken by the title bar: 14 points down, a quarter along, at least 84 points in, past the three buttons. Where
  something lies over that spot it is the middle, then three quarters; a window whose title bar is covered has
  no light. A quarter comes first since her island hangs from the middle of the screen. The act waits for the
  light, as every step does (ADR 0953).
* **Along with it.** Once the act is done, the window it moved, raised or brought back, or the one in front of
  the app it opened, takes the light along: it glides to that window's title bar, then keeps up with it while it
  still moves. The shell looks every 50 ms, as it does while the light shows. It ends once the window stood
  still for 0.6 s, after 3 s at most, and at once when another act begins (`Control::goes_on`). Nothing waits
  for it and it presses nothing. Where no light showed yet, as for an app just opened, it sets off from the
  pointer.
* **Keys and verbs.** Keys and text for an app that tells no field show where she last pressed in that window,
  else on its title bar. A verb shows on its app's window. A turn of the wheel with no place is where the pointer
  is.
* **What stays.** The person's hands take it away, it is not shown while the screen is shared, an act behind
  their window leaves their arrow, and the person's own acts have no light (ADR 0784, 0830, 0925). The
  title bar is a window's own frame, not its content, and the light on it is her hand.
* **The look.** Five soft round layers and no hairline: a nearly white middle, cream round it, a deeper gold
  where it ends, and a glow close by and one out to about five times its radius. Half of it is gone 7 points
  from its middle, so it is as large as it was. The deeper gold keeps it seen on a white page and is the warmth
  round it on a dark one. It fades as one picture, but for its white middle, which goes first: a white light half
  gone is grey, and a cream one is still a light. It rests at three quarters rather than at 0.6. Its colours come
  from the theme's `eris`.

### Consequences

* Good, because every act on another app that can be seen now shows where it goes.
* Good, because where the light goes is worked out in the core and tested with no screen.
* Bad, because an act on a window now takes up to 0.94 s longer in the rich strength, as a click does.
* Bad, because the list of windows is read every 50 ms for up to 3 s after such an act.
* On Windows and Linux the driver tells no button yet: the light stands on the title bar.

### Confirmation

`crates/desk-core/tests/computer/light_windows.rs` (where it goes, what it follows and for how long, what lets
go of it), `crates/desk-overlay/tests/{follow,motion,draw}.rs` (a light brought or taken along at rest; the look
against the measured one, its softness, a white page), `crates/desk-computer/tests/place.rs`. By hand on a Mac:
ask her to put a window on the right half, minimise it, bring it back and close it, to open an app, and to type
in a browser.
