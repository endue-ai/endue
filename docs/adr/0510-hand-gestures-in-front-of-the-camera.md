---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Hand gestures in front of the camera: Vision in desk-sys, the gestures in the runtime

## Context and Problem Statement

The person wants to control the desk with their hands in front of the MacBook's own camera (#1149):
point to move the pointer, pinch to click or drag a window, sweep to change desktops, a call sign to
talk to Eris, and every gesture rebindable in settings at any time. Web views refuse the camera
(ADR 0216), so the page cannot run a hand model itself. Where do tracking and recognition live, who
may use them, and what does a gesture do?

## Decision Drivers

* Frames never leave the computer, and the camera is on only while the person turned gestures on
* The pointer a gesture moves is the person's own act, as a key they press (ADR 0444): no approval
* Nothing happens for a hand that only passes the camera
* The shapes macOS turns into video reactions (thumbs, victory, hearts) are not used
* Every gesture is a setting, as keys are (desk.keys.bindings)

## Considered Options

* MediaPipe Hands in the page (WASM): refused by ADR 0216, and slower than Vision on Apple silicon
* MediaPipe hand landmarks on ONNX Runtime in Rust: cross-platform, a 10 MB model to ship
* Apple Vision `VNDetectHumanHandPoseRequest` on an `AVCaptureSession` in desk-sys (chosen)

## Decision Outcome

Chosen: Vision in desk-sys, the recogniser in the runtime.

* **desk-sys `hands`** (feature `hands`): a `Tracker` trait, `os()` and a `FakeTracker`. On macOS
  the built-in camera at 640x480 with Center Stage off, late frames dropped, each frame's hands as
  21 mirrored points with chirality and confidence, at 15 to 60 frames a second (30 by default); a
  revoked grant or a stopped session ends tracking once. Elsewhere `os()` is none.
* **Bridge** `hands.start`, `hands.stop`, `hands.pointer`, events `hands.frame` and `hands.ended`:
  the runtime's alone, forbidden to every other caller. `hands.pointer` acts through desk-computer
  only with Accessibility granted and the computer stop down. A drag is `press` then `release`,
  posted as one drag at the release, since desk-computer has no held button yet.
* **Runtime `hands/`**: a One Euro filter, a shape per frame in hand sizes (pinch with a wider release
  than its start), two frames before a shape counts, and the movement of the palm for sweeps, pushes,
  waves and circles. A vertical push is said only once the hand stays in view, so a dropped hand is
  `hand-down` and nothing else.
* **Asleep by default.** Gesture control wakes on `hands.wake` (a held open palm) and sleeps on
  `hands.sleep` (the hand dropped or gone 3 s). Asleep, nothing else acts.
* **Settings**: `desk.hands.enabled` (off), `desk.hands.hand`, `desk.hands.sensitivity` (0.5 to 2)
  and `desk.hands.bindings` (`{ gesture, action, args? }` over the defaults, `""` takes one away),
  and Settings › Hand gestures with a menu per gesture.
* **On screen** (2026-12-19): while the camera tracks, a card at the bottom right, left of the
  canvas map (`hands/hud.ts`), shows how the hands are read: the camera's picture as the person sees
  themselves with the region that spans the screen marked, the followed hand's bones (strong while
  awake), a ring round the palm that fills while an open palm is held to wake, and under it the
  hand's shape and a sentence on what to do. Each gesture that acts, or wakes control, gets a toast
  over the card with its name and what it did; asleep, a hand that passes gets none. The picture is
  a canvas, so a frame changes no element of the page. The compositor draws both over the windows
  as the part `desk.hands`, which hears no press: a hand moves the pointer through it.
* **Measured on real hands** (2026-12-25): 540 public photos and simulated moving hands went through
  Vision and the recogniser, and showed what one drawn hand could not:
  * A frame says its `aspect`. The points are fractions of a 4:3 picture, so a hand's shape is measured
    with x and y in one unit; else a finger across the picture reads shorter than one up it.
  * Four fingers out are an open palm wherever the thumb is: people hold up a flat hand as well.
  * With the little finger out alone, a thumb nearer the hand still makes the call sign.
  * The hand coming back from a sweep is no sweep of its own (`hands/way-back.ts`), so a swipe is not
    undone by its own return. A sweep the other way counts once the hand has rested, more than half
    way back or for 1.5 s where the sweep took it.
  * A `double` within a second of a `click` posts only the second press. The first pinch has clicked
    already: waiting to see whether a second one follows would delay every click.
  * A frame that comes a little early is kept (three quarters of the time a frame has), since a
    camera's frames come unevenly.
  * A computer without a camera answers `not_found` before the OS asks for one, and Settings says that
    no camera is connected.

### Consequences

* Good, because no model ships and no frame is copied out of desk-sys: points only cross the bridge.
* Good, because the recogniser is plain TypeScript on recorded points: every gesture is tested on
  Linux without a camera.
* Bad, because only macOS tracks; Windows and Linux need the ONNX path later behind the same trait.
* Bad, because a drag moves the window only at the release until desk-computer can hold a button.
* Bad, because the thresholds come from photos and simulated movement: they need a by-hand pass on a
  MacBook.
