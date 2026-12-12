---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# The first run shows the shell's Eris, and switches the desk on as the shell draws it

## Context and Problem Statement

ADR 0570 gave the shell's Eris three shells of dots in a voice cloud and left the first run on the old
glass orb. The first run's desk was a wireframe: outlined boxes, a dashed slot, text buttons for the
sources, each piece formed in the middle of the screen inside a targeting ring. The person found it
looked like a sketch and asked for the new Eris, a desk that looks like the one it becomes, a modern
switch-on and better cards for choosing what Eris may see. The first run is a UI app in an overlay
frame: it imports plain modules from the Eris app's folder, never the runtime's TypeScript. How does
it show the same body?

## Decision Drivers

* One body for Eris in the shell and in the first run, with no second drawing of her to keep in step
* No change to `specs/`, the bridge, the tokens or the compositor
* The first run keeps its timeline, its scenes and the tests that read them

## Considered Options

* Draw her again in the Eris app's folder, by hand, in plain JavaScript
* Bundle the runtime's scene into one module in the Eris app's folder, generated and checked
* Serve her from the desk under `/_desk/`, as the app SDK is

## Decision Outcome

Chosen option: "Bundle the runtime's scene into one module", because it is her one drawing and needs
nothing new from the desk. `packages/runtime/src/eris/standalone.ts` runs the shell's scene on a page's
own frames; `scripts/eris-figure.mjs` bundles it with the pinned esbuild into
`apps/eris/ui/vendor/figure.js` (GENERATED header) and its test fails when the copy is stale.
`apps/eris/ui/orb.js` keeps its API on top of it and adds `speak`, `hear` and `think`: her body swells
with each line she says, the person's voice comes in through her cloud, and she thinks while the brain
answers. The scene takes a resolution, to draw her 1.55 times her box, and reads her tokens where she
stands, so the first run gives her the theme's `eris*` tokens or their nearest roles.

The frame is drawn as the shell draws its bars (card fill, hairline, line icons, the talk line) and
each piece comes in at its own place out of its edge, sharpening from a blur, its outline lit once in
her gold. The sources are cards with an icon, what she would see and a Connect/Connected state.

### Consequences

* Good, because the first run and the shell show the same Eris, and a change to her reaches both after
  `node scripts/eris-figure.mjs`.
* Good, because the desk the person sees switch on is the desk they get.
* Bad, because a generated 36 KB module is committed, and a change to the runtime's Eris needs the
  script run before its test passes.
* Bad, because she paints two canvases on every frame: in real time the opening holds 60 frames a
  second (`just perf-opening`), but a test that steps the fake clock through the whole first run takes
  about three times as long (first-run-offline.spec.ts got a longer timeout).

## More Information

ADR 0570, ADR 0254. `apps/onboarding/ui/{desk,boot,boot-frames,sources,icons}.js`, `apps/eris/ui/orb.js`.
`docs/ko/first-run-scenario.md` still describes the heads-up boot; it is source material, left as is.
