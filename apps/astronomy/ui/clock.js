export const DAY = 86400000;
export const J2000 = 2451545;
export const jd = (ms) => ms / DAY + 2440587.5;
export const FIRST = Date.UTC(1800, 0, 1);
export const LAST = Date.UTC(2051, 0, 1) - 1;
export const wrap = (n, period = 360) => ((n % period) + period) % period;
const clamp = (ms) => Math.max(FIRST, Math.min(ms, LAST));

export class Clock {
  constructor(start, elapsed = () => performance.now(), wall = Date.now) {
    this.wall = wall;
    this.live = start === undefined;
    this.elapsed = elapsed;
    this.anchor = elapsed();
    this.time = clamp(start ?? wall());
    this.rate = 1;
  }
  read() {
    const time = this.live ? this.wall() : this.time + (this.elapsed() - this.anchor) * this.rate;
    if (time < FIRST || time > LAST) this.seek(clamp(time));
    return clamp(time);
  }
  setRate(rate) {
    this.time = this.read();
    this.live = false;
    this.anchor = this.elapsed();
    this.rate = rate;
  }
  resumeLive() {
    this.live = true;
    this.rate = 1;
  }
  seek(time) {
    this.live = false;
    this.time = clamp(time);
    this.anchor = this.elapsed();
    this.rate = 0;
  }
}
