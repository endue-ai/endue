/**
 * Where a hand has been lately (ADR 0510): its samples over the last moments, and what they add up
 * to: how far it swept, how fast it moves, how often it turned back, how much nearer it came and
 * how far round it went. Positions are fractions of the frame; times are milliseconds.
 */

export interface Sample {
  t: number;
  x: number;
  y: number;
  /** The hand's size, which grows as it comes nearer the camera. */
  size: number;
}

/** How long a track keeps its samples. */
const KEEP_MS = 1600;

export class Track {
  #samples: Sample[] = [];

  push(sample: Sample): void {
    this.#samples.push(sample);
    const since = sample.t - KEEP_MS;
    while ((this.#samples[0]?.t ?? since) < since) this.#samples.shift();
  }

  clear(): void {
    this.#samples = [];
  }

  /** The samples of the last `ms`, oldest first. */
  within(ms: number): Sample[] {
    const last = this.#samples.at(-1);
    if (!last) return [];
    return this.#samples.filter((s) => s.t >= last.t - ms);
  }

  /** From the oldest sample of the last `ms` to the latest. */
  sweep(ms: number): { dx: number; dy: number; dt: number } {
    const s = this.within(ms);
    const first = s[0];
    const last = s.at(-1);
    if (!first || !last) return { dx: 0, dy: 0, dt: 0 };
    return { dx: last.x - first.x, dy: last.y - first.y, dt: last.t - first.t };
  }

  /** The speed over the last `ms`, in frame fractions a second. */
  velocity(ms: number): { vx: number; vy: number } {
    const { dx, dy, dt } = this.sweep(ms);
    if (dt <= 0) return { vx: 0, vy: 0 };
    return { vx: (dx * 1000) / dt, vy: (dy * 1000) / dt };
  }

  /** The latest size over the smallest of the last `ms`: above 1 when the hand came nearer. */
  growth(ms: number): number {
    const s = this.within(ms);
    const last = s.at(-1);
    if (!last) return 1;
    const least = Math.min(...s.map((x) => x.size));
    return least > 0 ? last.size / least : 1;
  }

  /** How often it turned back sideways in the last `ms`, counting swings of at least `amplitude`. */
  reversals(ms: number, amplitude: number): number {
    let turns = 0;
    let direction = 0;
    let anchor: number | undefined;
    for (const s of this.within(ms)) {
      if (anchor === undefined) {
        anchor = s.x;
        continue;
      }
      const moved = s.x - anchor;
      if (Math.abs(moved) < amplitude) {
        if (Math.sign(moved) === direction) continue;
        if (direction === 0) continue;
      }
      const now = Math.sign(moved);
      if (Math.abs(moved) >= amplitude) {
        if (direction !== 0 && now !== direction) turns += 1;
        direction = now;
        anchor = s.x;
      } else if (direction !== 0 && now === direction) {
        anchor = s.x;
      }
    }
    return turns;
  }

  /** How far round it went in the last `ms` (radians, clockwise on screen positive) and its length. */
  turning(ms: number): { angle: number; length: number } {
    const s = this.within(ms);
    let angle = 0;
    let length = 0;
    let heading: number | undefined;
    for (let i = 1; i < s.length; i++) {
      const a = s[i - 1] as Sample;
      const b = s[i] as Sample;
      const step = Math.hypot(b.x - a.x, b.y - a.y);
      if (step < 0.004) continue;
      length += step;
      const now = Math.atan2(b.y - a.y, b.x - a.x);
      if (heading !== undefined) {
        let turn = now - heading;
        while (turn > Math.PI) turn -= 2 * Math.PI;
        while (turn < -Math.PI) turn += 2 * Math.PI;
        angle += turn;
      }
      heading = now;
    }
    return { angle, length };
  }
}
