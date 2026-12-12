// The desk switches on piece by piece, each at its own place along the edge: it comes in out of that
// edge, sharpens from a blur, and its outline catches her light once as it settles (boot-frames.js).
// The centre stays hers and the person's.
import { AGENT, bootFrames, glowFrames, PIECE, total } from "./boot-frames.js";
import { EASE, reduced } from "./director.js";

export { AGENT, PIECE, total };

/** Animate before its start too (fill both): a piece that has not switched on yet is not seen. */
function play(d, node, frames, at, duration, fill = "both") {
  return d.timeline.add(node.animate(frames, { delay: at, duration, easing: "linear", fill }));
}

/**
 * Switch `node` on from `at`. Returns when it has settled. Reduced motion fades it in. `from` is the
 * edge it comes out of, `opacity` where it rests, `color` her light on its outline (her gold by
 * default), `times` PIECE or AGENT.
 */
export function boot(d, node, at, { from, opacity = 1, color, times = PIECE } = {}) {
  if (reduced) {
    play(d, node, [{ opacity: 0 }, { opacity }], at, 200);
    return at + 200;
  }
  if (color) node.style.setProperty("--boot", color);
  play(d, node, bootFrames({ from, opacity, ease: EASE }), at, times.appear);
  const lit = at + Math.round(times.appear * 0.45);
  play(d, node, glowFrames(), lit, times.glow + Math.round(times.appear * 0.55), "none");
  d.timeline.at(at + Math.round(times.appear * 0.3), () => d.sound.tick());
  const settled = at + total(times);
  d.timeline.at(at + times.appear, () => d.sound.click());
  return settled;
}
