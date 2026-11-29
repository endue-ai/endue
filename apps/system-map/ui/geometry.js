// Plane geometry for the map. Neighbouring cells stand D apart on the floor: x runs right, z away
// from the reader and y up. The camera is orthographic, so type keeps one size everywhere.

export const D = 150;
/** How tall a height is drawn, against a width. */
export const RISE = 0.8;

const RAD = Math.PI / 180;

/** @typedef {[number, number]} Point */

/** The middle of a cell of the hexagonal lattice. @returns {Point} */
export const slot = (q, r) => [D * (q + r / 2), -D * (Math.sqrt(3) / 2) * r];

/** The corners of a hexagon, counter-clockwise. `flat` turns a corner to the right. */
export function hexagon(x, z, radius, flat = false) {
  return Array.from({ length: 6 }, (_, i) => {
    const angle = RAD * (60 * i + (flat ? 0 : 30));
    return /** @type {Point} */ ([x + radius * Math.cos(angle), z + radius * Math.sin(angle)]);
  });
}

/** How far the edge of a hexagon with its corner up is from its middle, at an angle. */
export function hexEdge(radius, angle) {
  const turn = (((angle / RAD) % 60) + 60) % 60;
  return (radius * Math.cos(30 * RAD)) / Math.cos((turn > 30 ? turn - 60 : turn) * RAD);
}

/** Floor to screen: `scale` px per unit, `tilt` is how much depth is seen. */
export function camera({ x: cx, y: cy, scale, tilt }) {
  return (x, y, z) => [cx + x * scale, cy - (z * tilt + y * RISE) * scale];
}

export const middle = (a, b, t = 0.5) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

const curve = (a, corner, b, t) => middle(middle(a, corner, t), middle(corner, b, t), t);

/** A polygon with round corners, and the straight faces left between them. */
export function rounded(polygon, radius, steps = 3) {
  const n = polygon.length;
  const corners = polygon.map((corner, i) => {
    const [before, after] = [polygon[(i + n - 1) % n], polygon[(i + 1) % n]];
    const cut = (to) => middle(corner, to, Math.min(radius / distance(corner, to), 0.5));
    return { from: cut(before), corner, to: cut(after) };
  });
  return {
    points: corners.flatMap(({ from, corner, to }) =>
      Array.from({ length: steps + 1 }, (_, i) => curve(from, corner, to, i / steps)),
    ),
    faces: corners.map(({ to }, i) => [to, corners[(i + 1) % n].from]),
  };
}

/** A line of points with its bends rounded. */
export function bend(points, radius) {
  return points.flatMap((corner, i) => {
    if (i === 0 || i === points.length - 1) return [corner];
    const cut = (to) => middle(corner, to, Math.min(radius / distance(corner, to), 0.5));
    const [from, to] = [cut(points[i - 1]), cut(points[i + 1])];
    return [0, 0.25, 0.5, 0.75, 1].map((t) => curve(from, corner, to, t));
  });
}

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** The smallest convex polygon around the points, counter-clockwise. */
export function hull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const line = [];
    for (const point of list) {
      while (line.length > 1 && cross(line.at(-2), line.at(-1), point) <= 0) line.pop();
      line.push(point);
    }
    return line.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** Whether a segment enters a convex, counter-clockwise polygon. Touching its edge is not entering. */
export function enters(a, b, polygon) {
  let [start, end] = [0, 1];
  for (let i = 0; i < polygon.length; i++) {
    const [p, q] = [polygon[i], polygon[(i + 1) % polygon.length]];
    const [from, to] = [cross(p, q, a), cross(p, q, b)];
    if (from <= 1e-6 && to <= 1e-6) return false;
    if (from > 0 !== to > 0) {
      const t = from / (from - to);
      if (to > 0) start = Math.max(start, t);
      else end = Math.min(end, t);
    }
  }
  return end - start > 1e-6;
}

/** Where the segment from a to b first meets the polygon's outline. */
export function meets(a, b, polygon) {
  let first = 1;
  for (let i = 0; i < polygon.length; i++) {
    const [p, q] = [polygon[i], polygon[(i + 1) % polygon.length]];
    const [side, other] = [cross(p, q, a), cross(p, q, b)];
    const [from, to] = [cross(a, b, p), cross(a, b, q)];
    if (side > 0 !== other > 0 && from > 0 !== to > 0)
      first = Math.min(first, side / (side - other));
  }
  return middle(a, b, first);
}

/** The area a convex polygon and a rectangle share. */
export function sharedArea(polygon, { left, top, right, bottom }) {
  const sides = [
    [0, left, 1],
    [0, right, -1],
    [1, top, 1],
    [1, bottom, -1],
  ];
  let shape = polygon;
  for (const [axis, at, sign] of sides) {
    const inside = (point) => (point[axis] - at) * sign >= 0;
    shape = shape.flatMap((point, i) => {
      const next = shape[(i + 1) % shape.length];
      const kept = inside(point) ? [point] : [];
      if (inside(point) === inside(next)) return kept;
      return [...kept, middle(point, next, (at - point[axis]) / (next[axis] - point[axis]))];
    });
    if (!shape.length) return 0;
  }
  let area = 0;
  for (let i = 0; i < shape.length; i++) {
    const [p, q] = [shape[i], shape[(i + 1) % shape.length]];
    area += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(area) / 2;
}
