/**
 * Eris's body (ADR 0570): three shells of dots, one inside the other, each turning at its own pace
 * about one axis. The outer shell is dots alone; the middle and the inner one are meshed, each dot
 * to the dots nearest it; a few threads join those two where they pass close, and one face of the
 * middle shell is gold. Pure and deterministic: the same density always gives the same body.
 */

export type Vec3 = readonly [number, number, number];

/** How many dots each shell has, the outer one first. */
export interface Density {
  outer: number;
  middle: number;
  inner: number;
}

export const DENSITIES = {
  airy: { outer: 170, middle: 76, inner: 30 },
  balanced: { outer: 250, middle: 112, inner: 44 },
  dense: { outer: 340, middle: 152, inner: 58 },
} as const satisfies Record<string, Density>;

export type DensityName = keyof typeof DENSITIES;

/** Where she is seen from: a little above, so her axis leans to the eye; thinking turns it. */
export const VIEW_IDLE: Vec3 = [0.06, 0.45, 1];
export const VIEW_THINKING: Vec3 = [-0.12, 0.4, 1];

/**
 * The shells, the outer one first: the radius as a fraction of R, how far it turns for one turn of
 * the outer shell (the sign is the way), how far a dot strays from the radius, the share of gold
 * dots and the smallest dot.
 */
export const SHELLS = [
  { radius: 1, turn: 1, jitter: 0.01, gold: 0.02, size: 0.55 },
  { radius: 0.64, turn: -1.6, jitter: 0.02, gold: 0.04, size: 0.55 },
  { radius: 0.33, turn: 8 / 3, jitter: 0.03, gold: 0.1, size: 0.7 },
] as const;

export interface Dot {
  /** Its shell: 0 the outer, 1 the middle, 2 the inner. */
  shell: number;
  /** Height along the axis, distance from it and angle about it; lengths are fractions of R. */
  h: number;
  rho: number;
  th: number;
  /** Radius in pixels on a sphere of R 102, and opacity. */
  size: number;
  alpha: number;
  gold: boolean;
  /** Where an outer dot is in its twinkle, radians. */
  tw: number;
}

/** Two dots joined, by their indices; nearer dots are joined more strongly. */
export interface Link {
  a: number;
  b: number;
  w: number;
}

export interface Mesh {
  dots: Dot[];
  /** The mesh of the middle shell and of the inner one. */
  links: Link[];
  /** From the middle shell to the inner one: seen only where the two dots pass close. */
  threads: Link[];
  /** The gold face: three dots of the middle shell. */
  face: readonly [number, number, number];
}

const TAU = 2 * Math.PI;
/** No two dots of a shell are nearer than this share of an even spacing. */
const GAP = 0.72;
/** A dot is joined to at most this many others, each within this many spacings. */
const JOINS = 3;
const REACH = 1.9;
/** A thread's ends differ by at most this much of R in height and in distance from the axis. */
const THREAD_NEAR = 0.36;
/** The gold face looks this way at the start of a turn. */
const FACE_TO: Vec3 = [0.55, 0.5, 0.67];

export function normalize(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** Seeded PRNG (mulberry32): values in [0, 1). */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Orthonormal basis (right, up, to the eye) for an eye that looks along `view`. */
export function basisFor(view: Vec3): readonly [Vec3, Vec3, Vec3] {
  const v = normalize(view);
  const u1 = normalize(cross([0, 1, 0], v));
  const u2 = cross(v, u1);
  return [u1, u2, v];
}

/** Where a dot is before any turn, with the axis up; `turned` is its shell's angle. */
export function position(d: Pick<Dot, "h" | "rho" | "th">, turned = 0): Vec3 {
  return [d.rho * Math.cos(d.th + turned), d.h, d.rho * Math.sin(d.th + turned)];
}

const apart = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** The even spacing of `count` dots on a sphere of radius 1. */
const spacing = (count: number) => Math.sqrt((4 * Math.PI) / Math.max(1, count));

/** One shell: dots thrown at random on the sphere, each kept only where it crowds no other. */
function shell(index: number, count: number, seed: number): Dot[] {
  const { radius, jitter, gold: share, size } = SHELLS[index] ?? SHELLS[0];
  const rand = random(seed);
  const least = GAP * spacing(count);
  const placed: Vec3[] = [];
  const dots: Dot[] = [];
  for (let tries = 0; dots.length < count && tries < count * 400; tries++) {
    const z = 2 * rand() - 1;
    const phi = TAU * rand();
    const s = Math.sqrt(1 - z * z);
    const unit: Vec3 = [s * Math.cos(phi), z, s * Math.sin(phi)];
    if (placed.some((p) => apart(p, unit) < least)) continue;
    placed.push(unit);
    const r = radius * (1 + (rand() * 2 - 1) * jitter);
    const gold = rand() < share;
    dots.push({
      shell: index,
      h: z * r,
      rho: s * r,
      th: phi,
      size: Math.round((size + rand() * 0.9) * 10) / 10 + (gold ? 0.9 : 0),
      alpha: gold ? 1 : 0.55 + rand() * 0.45,
      gold,
      tw: rand() * TAU,
    });
  }
  return dots;
}

/** The mesh of one shell: the nearest pairs first, no dot joined more than JOINS times. */
function meshed(dots: readonly Dot[], index: number, count: number): Link[] {
  const reach = REACH * GAP * spacing(count) * (SHELLS[index]?.radius ?? 1);
  const at = dots.map((d) => position(d));
  const pairs: [number, number, number][] = [];
  for (let i = 0; i < dots.length; i++) {
    if (dots[i]?.shell !== index) continue;
    for (let j = i + 1; j < dots.length; j++) {
      if (dots[j]?.shell !== index) continue;
      const d = apart(at[i] as Vec3, at[j] as Vec3);
      if (d < reach) pairs.push([d, i, j]);
    }
  }
  pairs.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
  const joins = new Array<number>(dots.length).fill(0);
  const links: Link[] = [];
  for (const [d, a, b] of pairs) {
    if ((joins[a] ?? 0) >= JOINS || (joins[b] ?? 0) >= JOINS) continue;
    joins[a] = (joins[a] ?? 0) + 1;
    joins[b] = (joins[b] ?? 0) + 1;
    links.push({ a, b, w: 1 - (0.6 * d) / reach });
  }
  return links;
}

/** Threads from the middle shell to the inner one, between dots at about the same height. */
function threads(dots: readonly Dot[], count: number, seed: number): Link[] {
  const rand = random(seed);
  const of = (index: number) => dots.flatMap((d, i) => (d.shell === index ? [i] : []));
  const [middle, inner] = [of(1), of(2)];
  const made: Link[] = [];
  if (middle.length === 0 || inner.length === 0) return made;
  for (let tries = 0; made.length < count && tries < count * 200; tries++) {
    const a = middle[Math.floor(rand() * middle.length)] ?? 0;
    const b = inner[Math.floor(rand() * inner.length)] ?? 0;
    const [p, q] = [dots[a] as Dot, dots[b] as Dot];
    if (Math.hypot(p.rho - q.rho, p.h - q.h) < THREAD_NEAR) made.push({ a, b, w: 0.9 });
  }
  return made;
}

/** The gold face: the middle shell's dot that looks most towards FACE_TO, and the two of its seven
 * nearest that make the fullest triangle with it (the most area for its edges). */
function goldFace(dots: readonly Dot[]): readonly [number, number, number] {
  const middle = dots.flatMap((d, i) => (d.shell === 1 ? [i] : []));
  const at = (i: number) => position(dots[i] as Dot);
  const to = normalize(FACE_TO);
  const facing = (i: number) => {
    const p = normalize(at(i));
    return p[0] * to[0] + p[1] * to[1] + p[2] * to[2];
  };
  const best = middle.reduce((a, b) => (facing(b) > facing(a) ? b : a), middle[0] ?? 0);
  const near = middle
    .filter((i) => i !== best)
    .sort((a, b) => apart(at(best), at(a)) - apart(at(best), at(b)) || a - b)
    .slice(0, 7);
  let pick: [number, number] = [near[0] ?? best, near[1] ?? best];
  let fullest = 0;
  for (let i = 0; i < near.length; i++) {
    for (let j = i + 1; j < near.length; j++) {
      const [p, q, r] = [at(best), at(near[i] ?? best), at(near[j] ?? best)];
      const u: Vec3 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
      const v: Vec3 = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const n = cross(u, v);
      const edges = apart(p, q) + apart(p, r) + apart(q, r);
      const full = Math.hypot(n[0], n[1], n[2]) / 2 / (edges * edges || 1);
      if (full > fullest) {
        fullest = full;
        pick = [near[i] ?? best, near[j] ?? best];
      }
    }
  }
  return [best, pick[0], pick[1]];
}

export function generateMesh(density: Density, seed = 31): Mesh {
  const counts = [density.outer, density.middle, density.inner];
  const dots = counts.flatMap((count, index) => shell(index, count, seed + index));
  return {
    dots,
    links: [...meshed(dots, 1, density.middle), ...meshed(dots, 2, density.inner)],
    threads: threads(dots, Math.round(density.middle * 0.43), seed + 11),
    face: goldFace(dots),
  };
}
