---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris is three shells of dots in a voice cloud, and swells with a voice

Replaces the look of the shell's Eris (#70, the canvas mesh ADR 0027 names); ADR 0027 left her look
to the person. Her six states, her box, her place (ADR 0254), her rest (ADR 0164), Dysnomia and her
helpers' moons stay.

## Context and Problem Statement

Eris was a glass ball of a ringed mesh whose nine sound rings a voice moved by at most 6 % of her
radius: a conversation hardly showed, and neither did who was speaking. The person asked for a
livelier body, like an atom, that shows a conversation, and chose one from drafts: a sphere of dots,
small satellites, a cloud of particles outside her that carries the voices, and a body that grows
and shrinks with them, in the gold she has. How is that drawn in the shell without a change to her
box, to what hears the pointer or to the compositor?

## Decision Drivers

* One body in every state and at every size; the six states and `Look` stay
* A conversation shows who speaks and which way the sound goes
* Her 128×138 box, her place and what takes the pointer do not change
* Nothing moves at rest (ADR 0164), and reduced motion moves nothing
* Colours are theme tokens; she reads in dark and light
* No change to `specs/`, `brand/` or `compositor_window`

## Considered Options

* Keep the mesh and add a cloud around it
* Three shells of dots in her box, and the cloud on a canvas of its own around it
* One larger canvas in a larger box

## Decision Outcome

Chosen option: "Three shells of dots in her box, and the cloud on a canvas of its own around it",
because it is the body the person chose, and her box, her place and her presses stay as they are. A
larger box would take the presses of every window under her cloud.

* **Body** (`mesh.ts`, `draw.ts`): three shells at 1, 0.64 and 0.33 of R that turn once in 48, 30
  and 18 s, the middle one the other way. The outer shell is dots alone; the inner two are meshed,
  a few threads join them where they pass close, and one face of the middle shell is gold. The
  density setting is the number of dots (balanced: 250, 112, 44). Under them is an opaque ground in
  the desk's background, the glow of her core and her limb.
* **Voice cloud** (`cloud.ts`): three sheets of seven strands of 120 particles, on a 232 px canvas
  around her body and above it, which takes no pointer. A voice ripples a sheet, each of the nine
  bands as a wave of its own length. The person's voice reaches the outermost sheet at once, a sheet
  nearer every 70 ms, and only then the rim: 210 ms after the sound, where it was at once; the cloud
  is theirs while she listens, in the silver violet of her moon. Her own pulses go on past the rim
  to the sheets at their pace (`RingFrame.cloud`). It draws in while she listens and closes on her,
  swept by a light, while she thinks.
* **Swell** (`swell.ts`): her whole body grows with a voice on a spring, by up to 34 % at the full
  strength of her own as it leaves her core and 20 % of the person's as it reaches her outer shell.
  A cue's wave in the quiet rings lights her shells and swells nothing; quiet, she breathes by
  1.2 %, and thinking she draws in by 4 %.
* **Stars** (`stars.ts`): three points of light circle her, hidden behind her body.
* **Colours** (`palette.ts`): her lines, glow and cloud are `eris`; her dots are `eris` lifted
  towards the desk's `text`, so they read in light too; the person's voice is `erisMoonLit` with
  `erisFrost`; an alert draws all of it in `warning` or `danger`. No new token.
* **In the talk line** (`orb.ts`): the same body with 44 and 14 dots.
* The cloud is no part of the system layer (ADR 0160): the page's pixels are drawn over the windows
  wherever no window lies over what the page draws of another, so it shows over the windows and the
  press under it is the window's.

### Consequences

* Good, because who speaks and where the sound goes can be seen from across the desk.
* Good, because the bridge, the specs, the tokens and the compositor are untouched, and the tests
  that read her (`data-mesh`, `data-rings`, `data-voice`) read her still; `data-cloud` is new.
* Good, because a frame costs the page less script time than the mesh did: 1.5 ms listening and
  1.8 ms thinking against 3.1 ms, over 300 frames of the browser desk at 2x in headless Chromium.
* Bad, because her rim answers the person's voice 210 ms later than it did; her cloud answers at
  once.
* Bad, because the cloud reaches 52 px past her box: the talk line and her words lie over it, and
  where a window lies over another window's title bar the cloud is cut.
* Bad, because more pixels change at every frame while she is out, and this was measured only in
  the browser desk: `just perf-motion` has not run with it.
* Bad, because `brand/eris`, the first run and `apps/eris` still show the mesh poses until the
  maintainers redraw them.

## More Information

ADR 0027, ADR 0164, ADR 0254. `packages/runtime/src/eris/{mesh,draw,cloud,swell,stars,palette,orb}.ts`;
`packages/runtime/e2e/shell-eris.spec.ts`. `docs/ko/desk-structure.md` does not describe her body.
