---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Her light and threads move outside the desk where her work shows rich

Amends [ADR 0790](0790-her-threads-reach-windows-outside-the-desk-calm-over-other-apps.md) (nothing moves
over other apps, whatever the strength) and
[ADR 0925](0925-her-hand-is-a-small-round-light-in-the-arrows-place.md) (her light is drawn where a step
goes as it begins).

## Context and Problem Statement

Outside the desk her work was still pictures: the light was on one button, then on another, and a line of
dots led to a rim. A person who looks up for a moment cannot tell which way things go, or that a button was
pressed rather than looked at. The product's picture of her work, which people chose, moves: her light
glides to where she acts, presses, and leaves a ring; small lights run along a hanging thread to the window
she works in, whose rim glows. How does it move without heating the GPU, without covering what the person
reads, and without the light coming after what it is said to have done?

## Decision Drivers

* The light is the cause: what she presses answers once the light has pressed it
* ADR 0790's rules hold: never over a window's content, nothing while the screen is shared
* The person's choice of calm, and less motion asked of the OS, keep everything still
* Nothing is drawn again while nothing moves
* A row of quick steps stays quick

## Considered Options

* Where the strength is rich, the light and the threads move, and a step waits for the light
* They move, and the light catches up with steps already sent
* Everything outside the desk stays still

## Decision Outcome

Chosen option: "a step waits for the light". A light that comes half a second after the app has answered
says something untrue.

* **When.** `eris_threads` carries `moves`: the strength is `rich` (the default), motion is not reduced and
  her work shows outside the desk. The page sends it whenever one of them changes. Otherwise all is as ADR
  0790 and ADR 0925 have it.
* **The light.** It sets off from where it stands, or from the person's pointer, whose place it takes (an act
  behind their window comes where it goes, as their pointer stays theirs). A way takes 0.5 to 0.8 s by its
  length, setting off and arriving slowly; within one control, or in a row of steps less than 0.6 s apart,
  0.25 s. It then shrinks to three quarters in 0.14 s, the step is sent, and a ring spreads from 14 to 44
  points in 0.45 s. It stays full for 1.2 s after an act before it dims to its rest.
* **The step waits.** The shell tells the core how long a way takes (`Core::light_takes`); the core asks
  before each step of an agent's act and waits that long. What it presses is looked at again after the wait,
  the stop ends it, and it is not counted in how long an act took (ADR 0900). A step that goes nowhere on the
  screen, and every act of the person's own, waits for nothing.
* **The threads.** From her island, whenever it shows, a line hangs to the near side of the window, bowed
  0.27 of its length; three lights run along it, two seconds each, only while she works there, not while it
  waits for the person or is cut. The desk's page then draws no part of it. From her point on the desk the
  line stays straight, as the page's part and the overlay's meet on it. A rim is lit up to 0.9 with a glow of
  28 points, less where a window in front lies nearer. Threads come in 0.4 s and go in 0.35 s.
* **The look.** Where it moves, the rim lies against the window's frame, 1.5 points off it, the dots of a line
  are finer (1.9 points across, 7.5 apart), and both take a deeper shade of the thread colour, which holds on
  a white page. Her light has a pale middle, a hairline and a soft glow, in the calm strength as well.
* **Drawing.** desk-overlay's `Motion` keeps what moves for each display and says when to draw next: every
  16 ms while something glides or fades, every 33 ms while only lights run along a thread, never while all is
  still. A display's window goes once what it showed has faded, at once when the screen is shared.

### Consequences

* Good, because the person sees where she goes before she acts, in time to stop her.
* Good, because the timing is in one crate with no window in it, tested to the millisecond.
* Bad, because a step of hers takes up to 0.94 s longer than it would; a row of quick ones 0.39 s.
* Bad, because a see-through window over the display is composed 30 times a second while she works in a
  window outside the desk. How much power that takes is to be measured on a Mac.

### Confirmation

`crates/desk-overlay/tests/{motion,strands,follow,draw}.rs` and its `glide`, `way` modules (when and where all
of it moves), `crates/desk-core/tests/computer/light.rs` (the wait, the stop in it, a control that changed
during it), `crates/desk-computer/tests/place.rs`, `packages/runtime/src/eris/outside-threads.test.ts` (when it
moves). By hand on a Mac: with the strength rich and Listening off, ask her to do something in another app,
and watch the light press before the app answers; the same with Reduce motion on, where nothing moves.
