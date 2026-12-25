// The one shape the GPU draws: a unit cube centred on the origin, as triangles with each face's
// normal, and as its twelve edges for outlines. Every box of the scene is this cube moved and sized
// by its instance.

const FACES = /** @type {const} */ ([
  [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  [
    [-1, 0, 0],
    [0, 0, 1],
    [0, 1, 0],
  ],
  [
    [0, 1, 0],
    [0, 0, 1],
    [1, 0, 0],
  ],
  [
    [0, -1, 0],
    [1, 0, 0],
    [0, 0, 1],
  ],
  [
    [0, 0, 1],
    [1, 0, 0],
    [0, 1, 0],
  ],
  [
    [0, 0, -1],
    [0, 1, 0],
    [1, 0, 0],
  ],
]);

/** Six numbers a vertex: its position, then its normal. */
export const STRIDE = 6;

/** 36 vertices, two triangles a face, counter-clockwise seen from outside. */
export const CUBE = (() => {
  const out = [];
  for (const [n, u, v] of FACES) {
    /** @param {number} a @param {number} b */
    const at = (a, b) => [0, 1, 2].map((i) => n[i] * 0.5 + u[i] * a * 0.5 + v[i] * b * 0.5);
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, -1],
      [1, 1],
      [-1, 1],
    ])
      out.push(...at(a, b), ...n);
  }
  return new Float32Array(out);
})();

/** 24 vertices, two an edge, with no normal (drawn unlit). */
export const EDGES = (() => {
  const out = [];
  const corners = [-0.5, 0.5];
  for (let axis = 0; axis < 3; axis++)
    for (const a of corners)
      for (const b of corners)
        for (const c of corners) {
          const p = [0, 0, 0];
          p[axis] = c;
          p[(axis + 1) % 3] = a;
          p[(axis + 2) % 3] = b;
          out.push(...p, 0, 0, 0);
        }
  return new Float32Array(out);
})();

/** The light the faces are shaded by: from above, in front and to the right. */
export const LIGHT = [0.4, 0.8, 0.5];
