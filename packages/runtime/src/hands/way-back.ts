/**
 * The way back of a sweep (ADR 0510): a hand that swept aside comes back, and that is no sweep of
 * its own, or each change of desktop would undo itself. After a sweep, sweeps the other way along
 * the same line are the hand coming back, until it rests: more than half way back, or for a while
 * where the sweep took it, since a hand that stays there is asked back on purpose. A sweep the same
 * way again starts over. Positions are screen fractions, times milliseconds.
 */
import type { Track } from "./motion";

type Axis = "x" | "y";

/** At rest: slower than `speed` screens a second over the last `ms`, seen for at least `least`;
 * `away` is how long a hand rests where it swept to before its next sweep counts either way. */
const REST = { ms: 150, least: 90, speed: 0.4, away: 1500 } as const;

export class WayBack {
  /** Where the sweep began, the farthest it took the hand, which way it went (1 or -1) and since
   * when the hand rests. */
  #swept: { axis: Axis; from: number; far: number; sign: number; rests?: number } | undefined;

  /** A sweep of `by` along `axis` that has come to `at`. */
  begin(axis: Axis, by: number, at: { x: number; y: number }): void {
    this.#swept = { axis, from: at[axis] - by, far: at[axis], sign: Math.sign(by) };
  }

  /** Follow the hand to `at`, the latest of `track`, at `t`; whether its way back just ended. */
  follow(at: { x: number; y: number }, t: number, track: Track): boolean {
    const swept = this.#swept;
    if (!swept) return false;
    const { axis, from, sign } = swept;
    if ((at[axis] - swept.far) * sign > 0) swept.far = at[axis];
    const { dx, dy, dt } = track.sweep(REST.ms);
    const speed = (Math.abs(axis === "x" ? dx : dy) * 1000) / dt;
    if (dt < REST.least || speed >= REST.speed) {
      swept.rests = undefined;
      return false;
    }
    swept.rests ??= t;
    const back = (swept.far - at[axis]) * sign >= Math.abs(swept.far - from) / 2;
    if (!back && t - swept.rests < REST.away) return false;
    this.clear();
    return true;
  }

  /** Whether a sweep of `by` along `axis` is the hand coming back. */
  is(axis: Axis, by: number): boolean {
    return this.#swept?.axis === axis && Math.sign(by) === -this.#swept.sign;
  }

  clear(): void {
    this.#swept = undefined;
  }
}
