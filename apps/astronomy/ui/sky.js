import { DAY, J2000, jd, wrap } from "./clock.js";
import { RAD } from "./orbits.js";

const sin = (angle) => Math.sin(angle * RAD);

// Low-order apparent solar longitude of date (Meeus, Astronomical Algorithms, ch. 25).
export function solarLongitude(ms) {
  const t = (jd(ms) - J2000) / 36525;
  const mean = 280.46646 + 36000.76983 * t + 0.0003032 * t * t;
  const anomaly = 357.52911 + 35999.05029 * t - 0.0001537 * t * t;
  const center =
    (1.914602 - 0.004817 * t - 0.000014 * t * t) * sin(anomaly) +
    (0.019993 - 0.000101 * t) * sin(2 * anomaly) +
    0.000289 * sin(3 * anomaly);
  return wrap(mean + center - 0.00569 - 0.00478 * sin(125.04 - 1934.136 * t));
}

// Leading lunar longitude terms (Meeus ch. 47). Illuminated fraction neglects lunar latitude.
export function sky(ms) {
  const d = jd(ms) - J2000;
  const longitude = 218.31645 + 13.17639648 * d;
  const anomaly = 134.9634 + 13.06499295 * d;
  const elongation = 297.8502 + 12.19074912 * d;
  const latitudeArg = 93.2721 + 13.22935024 * d;
  const sunAnomaly = 357.5291 + 0.98560028 * d;
  const moon =
    longitude +
    6.289 * sin(anomaly) +
    1.274 * sin(2 * elongation - anomaly) +
    0.658 * sin(2 * elongation) +
    0.214 * sin(2 * anomaly) -
    0.186 * sin(sunAnomaly) -
    0.114 * sin(2 * latitudeArg);
  const solar = solarLongitude(ms);
  const phase = wrap(moon - solar);
  return {
    solar,
    phase,
    phaseIndex: Math.round(phase / 45) % 8,
    light: (1 - Math.cos(phase * RAD)) / 2,
  };
}

/** @type {Map<number, {index:number, time:number}[]>} */
const cache = new Map();
export function solarTerms(year) {
  const saved = cache.get(year);
  if (saved) return saved;
  const terms = [];
  let start = Date.UTC(year, 0, 1);
  for (let i = 0; i < 24; i++) {
    const index = (19 + i) % 24; // January's first crossing is 285 degrees.
    const delta = (ms) => wrap(solarLongitude(ms) - index * 15 + 180) - 180;
    let low = start,
      high = start + 18 * DAY;
    while (high - low > 1000) {
      const mid = (high + low) / 2;
      if (delta(mid) < 0) low = mid;
      else high = mid;
    }
    terms.push({ index, time: Math.ceil(high) });
    start = high + DAY;
  }
  cache.set(year, terms);
  return terms;
}
