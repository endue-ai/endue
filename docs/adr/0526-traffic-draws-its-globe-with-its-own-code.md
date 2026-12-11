---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Traffic draws its globe with its own code

Builds on ADR 0525 (where places come from), ADR 0164 (a surface at rest takes no frame), ADR 0246
(hidden, nothing is drawn), ADR 0325 (the chart colours that reach 3:1 as marks), ADR 0140 (WebGPU and
WebGL2 inside a surface) and ADR 0013 (an injected clock).

## Context and Problem Statement

Traffic's window shows where programs on this computer talk to: an arc from here to every place, as
wide as its rate, in its owner's colour, with a list beside it that says the same in words. A globe
needs a drawing of the earth, something to draw it with, and motion for live data. Should the app take a
3D or map engine, where does the earth's outline come from, and how does live motion sit with a desk
whose screen check says only the star moves on its own?

## Decision Drivers

* No engine or map service: nothing to vendor, nothing fetched, and no address leaves the computer
* The same model and list whatever the machine can draw with, and every arc's meaning in words
* 1,000 destinations and 300 live arcs in one pass, with draw calls that do not grow with the arcs
* At rest, hidden or under reduced motion the window asks for no frame

## Considered Options

* A 3D or map engine vendored into the app
* Tiles or an outline fetched from a service
* The app's own code on WebGPU, else WebGL2, else a flat map on a 2D canvas, from an outline it carries

## Decision Outcome

Chosen option: "the app's own code", because it draws all of the design in about 1,300 lines,
needs no network, and keeps one model under every mode.

* **The outline** is `assets/outline.txt`, 166 KB, written by `dev/make-outline.mjs` from Natural
  Earth 5.1.2 (public domain): its 1:110m countries (code, name, label point, rings) and its 1:50m
  populated places (name, country, position). It is not JSON, so formatters leave it alone. Countries
  answer a click and the flat map; cities answer "by city name" and a place with a country and no
  position. The README names the source and its licence.
* **One scene, three drawings.** `ui/scene.js` turns the rows in view into plain data: an arc per
  owner and place (width `1 + 0.75 · log10(rate / 100)`, 1 to 7 px; pulses that run the way more bytes
  go, at a pace from the rate; a fade over 30 s after the last byte), one mark per unplaced destination
  on a ring round the globe, and a ring for what is New. `ui/mesh.js` turns the scene into one triangle
  list each frame, so WebGPU (`draw-gpu.js`) and WebGL2 (`draw-gl.js`) make one draw call however many
  arcs there are; the flat map (`draw-flat.js`) is an equirectangular drawing of the same scene on a 2D
  canvas. Each mode has a canvas of its own, chosen once at load, and About names it. An owner's two
  letters are drawn at its arcs' far ends on a 2D overlay, and are on its row.
* **On the page's thread.** Building the mesh is one pass over the arcs, 20 segments each; tests count
  its steps, not milliseconds. A worker with an `OffscreenCanvas` (ADR
  0325) would add a second copy of the scene per frame for no gain at this size, so the drawing stays
  on the page; `scripts/app-workers.mjs` gains no entry.
* **Frames.** A frame is asked for only when the scene's key, the view or an animation changed (ADR
  0164); hidden, none (ADR 0246). Under reduced motion there are no pulses, no fade, no ring and no
  Follow: the globe draws once per change, and arcs appear and disappear.
* **Motion is data.** Pulses, the fade, the New ring and Follow show live data, as a chart's colours
  do. The screen check's "only the star moves on its own" is read as about decoration; this page does
  not change `docs/design-system.md`.
* **Here** is a point the person picks on the globe or by a city's name, kept in `endue.traffic.home`.
  Until then arcs start at the near pole and a sentence asks for it. The computer's public address is
  never fetched.
* **New** is per owner and network (the network number when ADR 0525's database knows one, else the
  address), kept in the app's store until the row is opened.
* **Words for everything drawn.** The list (windowed by the app's own code) and the globe hold the same
  rows at every sample and scrubber minute; selecting in one selects in the other. Each row says its
  owner, place, network, rate each way, total, first seen and connections. "What is this?" shows the
  four values it would send (program, owner kind, network organisation, country) and sends them with
  `brain.ask` only on that yes, each time.

### Consequences

* Good, because nothing is vendored but a public-domain outline, and the window makes no network call
  while a database is in place.
* Good, because the three modes share the model, the list and the tests; draw calls are counted on
  stand-ins for each.
* Bad, because the outline is coarse (1:110m): small islands and close borders are approximate, and a
  click near a border may pick the neighbour.
* Bad, because WebGPU and WebGL2 inside a surface were measured on macOS only (ADR 0140); elsewhere the
  fallback order is relied on, and the look on a real GPU is checked by hand.

## More Information

[Issue #855](https://github.com/endue-ai/endue/issues/855), part of
[#852](https://github.com/endue-ai/endue/issues/852); `apps/traffic/README.md`.
