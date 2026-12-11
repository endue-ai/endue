/**
 * The One Euro filter (Casiez, Roussel and Vogel, CHI 2012): a low-pass filter whose cutoff rises
 * with speed, so a still hand's jitter is smoothed away and a fast move is followed with little
 * lag. `minCutoff` (Hz) sets how much a still hand is smoothed, `beta` how quickly speed opens it.
 */

const alpha = (cutoff: number, dt: number): number => {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
};

export class OneEuro {
  readonly #minCutoff: number;
  readonly #beta: number;
  readonly #dCutoff: number;
  #x: number | undefined;
  #dx = 0;
  #t: number | undefined;

  constructor(minCutoff = 1.2, beta = 8, dCutoff = 1) {
    this.#minCutoff = minCutoff;
    this.#beta = beta;
    this.#dCutoff = dCutoff;
  }

  /** The filtered value of `x` read at `t` milliseconds. */
  next(x: number, t: number): number {
    if (this.#x === undefined || this.#t === undefined || t <= this.#t) {
      this.#x = x;
      this.#t = t;
      return x;
    }
    const dt = (t - this.#t) / 1000;
    const dx = (x - this.#x) / dt;
    this.#dx += alpha(this.#dCutoff, dt) * (dx - this.#dx);
    const cutoff = this.#minCutoff + this.#beta * Math.abs(this.#dx);
    this.#x += alpha(cutoff, dt) * (x - this.#x);
    this.#t = t;
    return this.#x;
  }

  reset(): void {
    this.#x = undefined;
    this.#t = undefined;
    this.#dx = 0;
  }
}

/** A One Euro filter for a point. */
export class PointFilter {
  readonly #x: OneEuro;
  readonly #y: OneEuro;

  constructor(minCutoff?: number, beta?: number) {
    this.#x = new OneEuro(minCutoff, beta);
    this.#y = new OneEuro(minCutoff, beta);
  }

  next(x: number, y: number, t: number): { x: number; y: number } {
    return { x: this.#x.next(x, t), y: this.#y.next(y, t) };
  }

  reset(): void {
    this.#x.reset();
    this.#y.reset();
  }
}
