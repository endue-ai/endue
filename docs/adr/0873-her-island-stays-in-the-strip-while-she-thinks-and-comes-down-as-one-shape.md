---
status: accepted
date: 2026-12-20
decision-makers: Team endue
---

# Her island stays in the strip while she thinks and works, and comes down as one shape

## Context and Problem Statement

ADR 0604 and ADR 0846 bring the island down under the menu bar's strip for the whole of a spoken
turn: the words heard, a panel that says she thinks, then the result. ADR 0872 made it grow and
shrink with the theme's easing. A turn then fills a screen's top for a few seconds that say little
more than "she is on it", in the middle of the app the person works in, and the island opens the
same way whether she hears them or only works. The person compared drafts of how the island
should move. Which states should take the island down, and how should it move when it does?

## Decision Drivers

* A glance says what she does, without covering the app in front for longer than it must
* Hearing the person is the moment that matters most, and should read as such
* The island stays one black shape, as a display's notch is, while it changes
* Reduced motion takes each size at once, as it did

## Considered Options

* The strip stays while she thinks and works, and comes down only for listening and what she has
  to show (a live strip, with listening as one shape that swells)
* Down for the whole turn, as ADR 0604 had it, with a spring instead of easing
* Her figure leaving the island and coming down on its own
* Only a light on the strip, never coming down

## Decision Outcome

Chosen option: "a live strip, with listening as one shape that swells", because thinking and working
need one line, which the strip has room for, while what she hears and what she answers need the
room under it. Down for the whole turn covers the app for nothing; her figure on its own breaks the
one shape; a light alone cannot show what she heard.

* **The live strip** (`apps/eris/ui/hud-live.js`). While she thinks or works and has nothing to
  show, the island stays in the strip and widens to 460 points or the notch and two wings of 168,
  the wings a line of words had beside a notch: her figure, what she does ("Thinking" or "Working on
  it", in gold), how long she has been at it, and three dots that breathe on the right. The clock
  counts from when she began, from thinking on into working and under the pointer, and stops when she
  listens, shows something or rests.
* **A line typed to her.** With Listening off a typed line is no spoken turn but a task of her own,
  and it waits in the same strip. The agents at work and the microphone keep their place beside it.
* **What still comes down.** Listening, a result, choices, a step, what waits behind, the timers,
  the marks, subtitles, the field that is typed in and the pointer. Listening comes down as before;
  the rest of a turn keeps the room it had.
* **One shape that swells** (`eris_hud/shape.rs`, `apps/eris/ui/hud.css`). An edge that goes out
  goes by a spring, a little past and back: stiffness 420 and damping 32 for a mass of 1 in 400 ms,
  scaled to the theme's slow time, which goes about 2% past and is still by the end. On macOS the
  mask's width, height and corners each go by it where they grow (`CASpringAnimation`), and by the
  desk's easing where they shrink. The window has 3% more room on a side that grows, so the spring
  is never cut off. The page's strip widens by the same curve, as a CSS `linear()`.
* **An edge that comes in waits for the page.** The page draws two or three frames after the mask
  moves, so an edge that shrank at once cut her figure off at the side. A side that comes in starts
  35 ms late; one that goes out starts at once, because black ahead of the words is the island.
* **What is inside follows.** Her name and state fade in once the shape has begun to come down, and
  what the body shows rises in one after another, a quarter of the desk's fast time apart.

### Consequences

* Good, because most of a turn costs the app in front a strip as wide as the menu bar's middle.
* Good, because coming down now means she hears the person or has something to show.
* Good, because the edge and what is drawn in it move by one curve, so the shape never parts from
  its words.
* Bad, because the 35 ms were measured on one Mac; a much slower page would be cut off for a frame
  or two again.
* Bad, because the window is a few points larger than the island while it grows, and is the
  island's own size again only once it is there.
* Neutral, because on Windows and Linux it still takes each size at once.

## More Information

Amends [ADR 0872](0872-eris-is-typed-to-on-her-island.md) (growing),
[ADR 0846](0846-eris-island-hangs-from-the-top-of-the-display.md) (the turn under the strip) and
[ADR 0604](0604-a-small-hud-over-other-apps-shows-what-eris-heard.md) (a turn shown whole). Design
source: `docs/ko/desk-structure.md`, "데스크가 앞에 없을 때". Code: `apps/eris/ui/hud.js`,
`hud-live.js`, `hud-size.js`, `hud.css`, `hud-turn.css`; `desktop/desk/shell/src/eris_hud/shape.rs`.
