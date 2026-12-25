// The camera Inside looks through: it orbits the stack's middle (drag), comes closer or goes back
// (wheel), and finds which part is under a point (a click) by casting a ray into the parts' boxes.
// Matrices are column-major, as WebGL2 and WGSL read them.

/**
 * @typedef {import("./layout.js").Layout} Layout
 * @typedef {import("./layout.js").Vec3} Vec3
 * @typedef {Float32Array} Mat4
 */

const FOV = Math.PI / 4;
const PITCH_MAX = 1.35;

/** @param {Vec3} a @param {Vec3} b @returns {Vec3} */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
/** @param {Vec3} a @param {Vec3} b @returns {Vec3} */
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
/** @param {Vec3} a @returns {Vec3} */
const unit = (a) => {
  const n = Math.hypot(...a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};
/** @param {Vec3} a @param {Vec3} b */
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** a × b, column-major. @param {Mat4} a @param {Mat4} b */
export function multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + r] * b[c * 4 + k];
      out[c * 4 + r] = sum;
    }
  return out;
}

/** The inverse of a matrix; undefined when it has none. @param {Mat4} m */
export function invert(m) {
  const inv = new Float32Array(16);
  const a = Array.from(m);
  const n = 4;
  const aug = Array.from({ length: n }, (_, r) => [
    ...Array.from({ length: n }, (_, c) => a[c * 4 + r]),
    ...Array.from({ length: n }, (_, c) => (c === r ? 1 : 0)),
  ]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++)
      if (Math.abs(aug[r][col]) > Math.abs(aug[pivot][col])) pivot = r;
    if (Math.abs(aug[pivot][col]) < 1e-12) return undefined;
    [aug[col], aug[pivot]] = [aug[pivot], aug[col]];
    const p = aug[col][col];
    for (let c = 0; c < 2 * n; c++) aug[col][c] /= p;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = aug[r][col];
      for (let c = 0; c < 2 * n; c++) aug[r][c] -= f * aug[col][c];
    }
  }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) inv[c * 4 + r] = aug[r][n + c];
  return inv;
}

/** @param {number} aspect @param {number} near @param {number} far */
function perspective(aspect, near, far) {
  const f = 1 / Math.tan(FOV / 2);
  // Depth from 0 to 1, as WebGPU clips; WebGL2 maps it with its own depth range.
  return new Float32Array([
    f / aspect,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    far / (near - far),
    -1,
    0,
    0,
    (near * far) / (near - far),
    0,
  ]);
}

/** @param {Vec3} eye @param {Vec3} at */
function lookAt(eye, at) {
  const z = unit(sub(eye, at));
  const x = unit(cross([0, 1, 0], z));
  const y = cross(z, x);
  return new Float32Array([
    x[0],
    y[0],
    z[0],
    0,
    x[1],
    y[1],
    z[1],
    0,
    x[2],
    y[2],
    z[2],
    0,
    -dot(x, eye),
    -dot(y, eye),
    -dot(z, eye),
    1,
  ]);
}

/** @param {Layout} layout */
export function createCamera(layout) {
  const middle = /** @type {Vec3} */ ([0, (layout.top + layout.bottom) / 2, 0]);
  const span = layout.top - layout.bottom;
  const reach = Math.max(span, layout.radius * 2);
  let yaw = 0.6;
  let pitch = 0.32;
  /** How much closer (below 1) or further than the whole model in sight. */
  let scale = 1;
  /** Far enough back that the stack and its ring fit the view's height and width. @param {number} aspect */
  const distance = (aspect) =>
    (Math.max(span, (layout.radius * 2) / aspect) / 2 / Math.tan(FOV / 2) + layout.radius) *
    1.1 *
    scale;
  /** @param {number} aspect */
  const eye = (aspect) => {
    const d = distance(aspect);
    return /** @type {Vec3} */ ([
      middle[0] + Math.sin(yaw) * Math.cos(pitch) * d,
      middle[1] + Math.sin(pitch) * d,
      middle[2] + Math.cos(yaw) * Math.cos(pitch) * d,
    ]);
  };
  /** @param {number} aspect */
  const matrix = (aspect) => {
    const d = distance(aspect);
    return multiply(perspective(aspect, d / 50, d + reach * 2), lookAt(eye(aspect), middle));
  };
  return {
    matrix,
    /** Turn by a drag of so many pixels. @param {number} dx @param {number} dy */
    orbit(dx, dy) {
      yaw -= dx * 0.008;
      pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, pitch + dy * 0.008));
    },
    /** Come closer (below 1) or go back (above 1). @param {number} by */
    zoom(by) {
      scale = Math.max(0.12, Math.min(3, scale * by));
    },
    /**
     * The part under a point of the view, x and y from -1 to 1, y up.
     * @param {number} x @param {number} y @param {number} aspect
     * @returns {import("./parts.js").Part | undefined}
     */
    pick(x, y, aspect) {
      const inv = invert(matrix(aspect));
      if (!inv) return undefined;
      /** @param {number} z @returns {Vec3} */
      const at = (z) => {
        const v = [x, y, z, 1];
        const out = [0, 0, 0, 0];
        for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[r] += inv[k * 4 + r] * v[k];
        return [out[0] / out[3], out[1] / out[3], out[2] / out[3]];
      };
      const from = at(0);
      const dir = unit(sub(at(1), from));
      let best = Number.POSITIVE_INFINITY;
      /** @type {import("./parts.js").Part | undefined} */
      let hit;
      for (const b of layout.boxes) {
        const t = rayBox(from, dir, b.center, b.size);
        if (t !== undefined && t < best) {
          best = t;
          hit = b.part;
        }
      }
      return hit;
    },
  };
}

/** Where a ray enters a box, or undefined. @param {Vec3} from @param {Vec3} dir @param {Vec3} c @param {Vec3} s */
export function rayBox(from, dir, c, s) {
  let near = Number.NEGATIVE_INFINITY;
  let far = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 3; i++) {
    const lo = c[i] - s[i] / 2;
    const hi = c[i] + s[i] / 2;
    if (Math.abs(dir[i]) < 1e-9) {
      if (from[i] < lo || from[i] > hi) return undefined;
      continue;
    }
    const t1 = (lo - from[i]) / dir[i];
    const t2 = (hi - from[i]) / dir[i];
    near = Math.max(near, Math.min(t1, t2));
    far = Math.min(far, Math.max(t1, t2));
  }
  return near <= far && far >= 0 ? Math.max(near, 0) : undefined;
}

/** @typedef {ReturnType<typeof createCamera>} Camera */
