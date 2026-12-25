import { J2000, wrap } from "./clock.js";
export const RAD = Math.PI / 180;

// Elements are evaluated in their source reference planes. Planet positions use JPL Table 1.
export function orbitAt(body, day) {
  if (body.terms) {
    const centuries = (day - J2000) / 36525;
    const [a, e, i, l, peri, node] = body.terms
      .slice(0, 6)
      .map((v, k) => v + centuries * body.terms[k + 6]);
    return { a, e, i, node, w: peri - node, m: l - peri, period: (360 * 36525) / body.terms[9] };
  }
  if (!body.elements) return null;
  // The Moon's line of apsides and ascending node move significantly within a year.
  // Mean lunar arguments of date (Meeus ch. 47), in the ecliptic frame used by the phase display.
  if (body.id === "m-301") {
    const d = day - J2000;
    const m = 134.9634 + 13.06499295 * d;
    const peri = 218.31645 + 13.17639648 * d - m;
    const node = 125.04455 - 0.05295377 * d;
    const [, a, e, i, , , , period] = body.elements;
    return { a, e, i, node, w: peri - node, m, period };
  }
  const [epoch, a, e, i, node, w, mean, period] = body.elements;
  return { a, e, i, node, w, m: mean + ((day - epoch) * 360) / period, period };
}

// Newton's solution to Kepler's equation; Halley's high eccentricity needs a nonzero seed.
export function eccentricAnomaly(mean, e) {
  const m = (wrap(mean + 180) - 180) * RAD;
  let angle = e < 0.8 ? m : Math.sign(m) * Math.PI;
  for (let i = 0; i < 16; i++) {
    const step = (angle - e * Math.sin(angle) - m) / (1 - e * Math.cos(angle));
    angle -= step;
    if (Math.abs(step) < 1e-12) break;
  }
  return angle;
}
export function position(orbit, angle = eccentricAnomaly(orbit.m, orbit.e)) {
  const { a, e, i, node, w } = orbit;
  const x = a * (Math.cos(angle) - e);
  const y = a * Math.sqrt(1 - e * e) * Math.sin(angle);
  const u = x * Math.cos(w * RAD) - y * Math.sin(w * RAD);
  const v = x * Math.sin(w * RAD) + y * Math.cos(w * RAD);
  return [
    u * Math.cos(node * RAD) - v * Math.cos(i * RAD) * Math.sin(node * RAD),
    u * Math.sin(node * RAD) + v * Math.cos(i * RAD) * Math.cos(node * RAD),
    v * Math.sin(i * RAD),
  ];
}
