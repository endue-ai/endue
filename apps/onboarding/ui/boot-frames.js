// The desk's switch-on, timing and keyframes (boot.js plays them): a piece comes in at its own place,
// out of the edge it stands on, sharpening from a blur with a small overshoot, and its outline
// catches her light once as it settles. Pure, so it is tested without a page.

/** A piece comes in (`appear`), then the light on its outline fades (`glow`), in ms. */
export const PIECE = { appear: 520, glow: 560 };
/** An agent takes a little longer: it is someone arriving, not a part switching on. */
export const AGENT = { appear: 620, glow: 760 };
/** How far a piece travels in from its edge, in px. */
export const SLIDE = 28;

/** How long a switch-on with `times` takes, from nothing to settled. */
export const total = (times) => times.appear + times.glow;

/**
 * Where a piece starts, relative to its place: out towards the edge it stands on.
 * @param {string | undefined} from
 */
export function offset(from) {
  if (from === "left") return [-SLIDE, 0];
  if (from === "right") return [SLIDE, 0];
  if (from === "top") return [0, -SLIDE];
  if (from === "bottom") return [0, SLIDE];
  return [0, 0];
}

/**
 * The keyframes of a piece coming in from `from` ("left", "right", "top", "bottom", or none: it grows
 * where it stands) and resting at `opacity`, over `times.appear`. `ease` eases the arrival.
 * @param {{ from?: string, opacity?: number, ease?: string }} options
 */
export function bootFrames({ from, opacity = 1, ease = "ease-out" }) {
  const [dx, dy] = offset(from);
  const start = from ? `translate(${dx}px, ${dy}px) scale(0.96)` : "scale(0.6)";
  const over = from
    ? `translate(${Math.round(-dx * 0.08)}px, ${Math.round(-dy * 0.08)}px)`
    : "scale(1.06)";
  return [
    { offset: 0, opacity: 0, filter: "blur(12px)", transform: start, easing: ease },
    { offset: 0.55, opacity, filter: "blur(1px)" },
    { offset: 0.75, transform: over, easing: "ease-in-out" },
    { offset: 1, opacity, filter: "blur(0px)", transform: "none" },
  ];
}

/** Her light on a piece's outline as it settles: bright as it lands, gone after `glow`. */
export function glowFrames() {
  const lit =
    "0 0 0 1px color-mix(in srgb, var(--boot) 70%, transparent), 0 0 28px color-mix(in srgb, var(--boot) 38%, transparent)";
  const out = "0 0 0 1px transparent, 0 0 28px transparent";
  return [
    { offset: 0, boxShadow: out },
    { offset: 0.2, boxShadow: lit },
    { offset: 1, boxShadow: out },
  ];
}
