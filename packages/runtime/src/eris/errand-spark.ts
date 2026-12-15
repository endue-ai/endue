/**
 * One spark of Eris's errands (`errand.ts`, ADR 0271) and how it is drawn: where it is on its
 * flight. Both ends of a flight are read again on every frame, Eris's body and the point of the
 * window's border that faces her (`edgeOf`), so the spark stays on the way between her and the
 * window while either moves or the desk pans. It flies the bow of the thread to that window
 * (`thread-way.ts`), which the thread canvas draws (`thread-canvas.ts`, ADR 0760), so it runs along
 * it. The spark is the head of a trail (`trail.ts`, FT-05, ADR 0408): three followers run behind it
 * on the same bow, by their share of the leg, and are gone while it rests.
 */
import type { Point } from "./errand-thread";
import { bow } from "./thread-way";
import { FOLLOWERS } from "./trail";

/** One spark of an errand, on its way to one place and back. */
export interface Spark {
  el: HTMLElement;
  /** What the spark is drawn on. */
  host: HTMLElement;
  /** How the way it flies bends (`thread-way.ts`): the bend of the thread to its window. */
  bend: number;
  /** The trail behind it, on the host. */
  followers: HTMLElement[];
  /** Where the spark is, in the host's coordinates. */
  at: Point;
  /** Where it is going, or is, now: read on every frame, so it follows the window and the pan. */
  aim: () => Point;
  /** The flight it is on: from where, how far (0 to 1), and how big and clear it is drawn. */
  from: () => Point;
  t: number;
  look: [number, number];
  /** Stops following, once it is home. */
  unfollow: () => void;
  /** The outbound leg; the way back waits for it. */
  out: Promise<void>;
  /** Its flights so far: one sent somewhere else stops where it was going before. */
  flight: number;
  /** Until it is home: away from her. */
  away: boolean;
}

/** Put the spark at `p`, `scale` big and `opacity` clear. */
export function place(spark: Spark, p: Point, scale = 1, opacity = 1): void {
  spark.at = p;
  spark.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
  spark.el.style.opacity = opacity.toFixed(3);
}

/** The trail behind a spark: `aria-hidden` dots on `host`, drawn by `render`. */
export function followersOf(host: HTMLElement): HTMLElement[] {
  return FOLLOWERS.map(() => {
    const dot = host.ownerDocument.createElement("span");
    dot.className = "errand-follower";
    dot.setAttribute("aria-hidden", "true");
    dot.style.opacity = "0";
    host.append(dot);
    return dot;
  });
}

/** Draw the spark where its ends are this frame; with reduced motion, at its end. */
export function render(spark: Spark, reduced: boolean): void {
  const from = spark.from();
  const aim = spark.aim();
  place(spark, bow(from, aim, reduced ? 1 : spark.t, spark.bend), ...spark.look);
  const [scale, opacity] = spark.look;
  const flying = !reduced && spark.t > 0 && spark.t < 1;
  spark.followers.forEach((dot, i) => {
    const f = FOLLOWERS[i];
    if (!f) return;
    dot.dataset.leg = spark.el.dataset.leg ?? "out";
    if (spark.el.dataset.ok) dot.dataset.ok = spark.el.dataset.ok;
    const p = bow(from, aim, Math.max(0, spark.t - f.lag), spark.bend);
    const shown = flying && spark.t > f.lag ? f.opacity * opacity : 0;
    dot.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -50%) scale(${(f.size * scale).toFixed(3)})`;
    dot.style.opacity = shown.toFixed(3);
  });
}
