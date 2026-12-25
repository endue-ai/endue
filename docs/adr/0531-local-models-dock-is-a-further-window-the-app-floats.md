---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# The Local models dock is a further window of the app, which the app floats itself

Builds on ADR 0441 (any windowed app can open again), ADR 0082 and ADR 0219 (floating windows stay
above the canvas), ADR 0413 (live readings), ADR 0164 (no frames at rest) and ADR 0013 (injected time).

## Context and Problem Statement

A model loaded on this computer holds memory while the person works in other windows, and nothing on
the desk says so until they open Local models again. The epic asks for a small window that stays above
the others with each loaded model's speed, context and memory, and an Unload on each. The desk gives an
app one frame, for its first surface, and adopts a surface placed `floating` as a normal window, so a
second, floating surface of the app cannot be opened today. How does the app get such a window without a
change to the desk or `specs/`?

## Decision Drivers

* No change to the desk, its window manager or the contracts in `specs/`
* The window stays above the window in use, and the person can move it, close it and find it again
* No cost at rest: with no model loaded nothing samples and nothing draws
* It works by keyboard, in six languages, at the desk's smallest window (240 by 160)

## Considered Options

* A second surface `dock` placed `floating`, with the desk changed to give it a frame of its own
* A further window of the app's own surface, opened with `desk.apps.open { another: true }` and floated
  by the app with `desk.windows.float`
* A panel inside the main window

## Decision Outcome

Chosen option: "a further window of the app's own surface". It needs only what the desk already offers
apps: `desk.apps.open` with `another` (ADR 0441) and the `desk.windows.*` commands, under a `cmd:invoke`
grant in the manifest. A panel in the main window is gone as soon as another window covers it, which is
the case the dock is for.

* **Which page is the dock.** The main page opens the window, writes its window key to
  `~/.endue/local-models/dock.json` and says it over a `BroadcastChannel` of the app's origin. A page whose
  `ctx.instance` is that key mounts the dock; the first window never does. The dock's page registers no
  command.
* **Its window.** The main page floats and pins it (`desk.windows.float`, `desk.windows.pin`), so it
  stacks above every canvas window, the focused one too (ADR 0219). Where the person last left it is read
  with `desk.windows.list` when it closes, kept in `dock.json` and given back with `desk.windows.move`.
  The dock's page sizes its own window to its header and first five rows as drawn, plus the border and
  title bar the desk draws round a page, never under 240 by 160; a sixth row scrolls.
* **Its readings.** The dock runs the live readings as the surface `dock`, finds the servers itself and
  reads the built-in engines the main page started from `engines.json`. With no model loaded it says so
  and asks for nothing.
* **Unload.** Ollama is asked to drop the model (`keep_alive: 0`); a built-in engine is the main page's
  process, so the dock runs the app's own `endue.local-models.eject`. Another server has no Unload, and
  the row says so. A model in the middle of an answer asks first.
* **Opening.** `endue.local-models.dock` toggles it from the palette; it is not offered to agents. With
  `endue.local-models.dock-auto` on (off by default) it opens when the app sees the first model loaded and
  closes a minute after the last one unloads; a load within that minute keeps it open.
* **Motion.** A bar easing to its new length and a speed counting to its new value show live data, as a
  chart's colours do, so they are not decoration; they take `--desk-motion-base` and change at once under
  reduced motion.

### Consequences

* Good, because the desk and `specs/` do not change, and any app can make the same kind of window.
* Good, because the dock costs nothing while no model is loaded.
* Bad, because the dock is a window of the app's own surface: the desk lists it with the app's other
  windows, and whether it comes back after a restart depends on the desk restoring that window.
* Bad, because the app keeps the dock's place itself; a desk-wide "remember where I put this" would
  replace `dock.json`.
* Bad, because the window's size counts on the desk's border and title bar (1 and 36 pixels); if those
  change, the dock is a few pixels off until its numbers follow.
