// Where a place is on the screen: on a globe seen from afar (orthographic) for WebGPU and WebGL2, or on a
// flat map (equirectangular) for the 2D canvas. Arcs, picks and the ring of the Unplaced, in both.

const RAD = Math.PI / 180;
/** How far out of the globe the ring of the Unplaced is, as a share of its radius. */
export const RING = 1.12;

/** The view: the point at the middle, and how near. @typedef {{ lon: number, lat: number, zoom: number }} View */
/** @typedef {"globe" | "flat"} Kind */

/** Longitude difference in -180..180. */
export const wrap = (/** @type {number} */ degrees) =>
  ((((degrees + 180) % 360) + 360) % 360) - 180;

/** A place as a point of the unit sphere. @returns {[number, number, number]} */
export function vectorOf(/** @type {number} */ lon, /** @type {number} */ lat) {
  const [l, p] = [lon * RAD, lat * RAD];
  return [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)];
}

/**
 * @param {Kind} kind @param {View} view @param {number} width @param {number} height
 */
export function projectionOf(kind, view, width, height) {
  const [cx, cy] = [width / 2, height / 2];
  const [l, p] = [view.lon * RAD, view.lat * RAD];
  const [sl, cl, sp, cp] = [Math.sin(l), Math.cos(l), Math.sin(p), Math.cos(p)];
  const radius = Math.min(width, height) * 0.42 * view.zoom;
  const scale = (width / 360) * view.zoom;

  /** A point of the world, scaled out by `up`, on the screen; and whether the globe hides it. */
  function globe(/** @type {[number, number, number]} */ w, up = 1) {
    const [x, y, z] = w;
    const east = (-sl * x + cl * y) * up;
    const north = (-sp * cl * x - sp * sl * y + cp * z) * up;
    const near = (cp * cl * x + cp * sl * y + sp * z) * up;
    const hidden = near < 0 && east * east + north * north < 1;
    return /** @type {[number, number, boolean]} */ ([
      cx + radius * east,
      cy - radius * north,
      !hidden,
    ]);
  }

  /** @returns {[number, number, boolean]} */
  function flat(/** @type {number} */ lon, /** @type {number} */ lat) {
    return [cx + wrap(lon - view.lon) * scale, cy - (lat - view.lat) * scale, true];
  }

  return {
    kind,
    radius: kind === "globe" ? radius : scale * 180,
    centre: /** @type {[number, number]} */ ([cx, cy]),
    /** A place on the screen, and whether it can be seen. */
    point: (/** @type {number} */ lon, /** @type {number} */ lat) =>
      kind === "globe" ? globe(vectorOf(lon, lat)) : flat(lon, lat),
    /**
     * An arc from one place to another, lifted off the earth in its middle: `count` + 1 points.
     * @param {[number, number]} from @param {[number, number]} to @param {number} count
     * @returns {Array<[number, number, boolean]>}
     */
    arc(from, to, count) {
      /** @type {Array<[number, number, boolean]>} */
      const out = [];
      if (kind === "flat") {
        // The short way round, even across the map's edge.
        const a = flat(from[0], from[1]);
        const b = [a[0] + wrap(to[0] - from[0]) * scale, cy - (to[1] - view.lat) * scale];
        const lift = Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.25;
        const [mx, my] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - lift];
        for (let at = 0; at <= count; at++) {
          const t = at / count;
          const [u, v, w] = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t];
          out.push([u * a[0] + v * mx + w * b[0], u * a[1] + v * my + w * b[1], true]);
        }
        return out;
      }
      const [a, b] = [vectorOf(from[0], from[1]), vectorOf(to[0], to[1])];
      const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
      const angle = Math.acos(dot);
      const lift = 0.04 + (0.22 * angle) / Math.PI;
      const sin = Math.sin(angle);
      for (let at = 0; at <= count; at++) {
        const t = at / count;
        const [u, v] =
          sin < 1e-6 ? [1 - t, t] : [Math.sin((1 - t) * angle) / sin, Math.sin(t * angle) / sin];
        const w = /** @type {[number, number, number]} */ (
          [0, 1, 2].map((i) => u * (a[i] ?? 0) + v * (b[i] ?? 0))
        );
        const length = Math.hypot(...w) || 1;
        out.push(
          globe([w[0] / length, w[1] / length, w[2] / length], 1 + lift * Math.sin(Math.PI * t)),
        );
      }
      return out;
    },
    /** Where a mark of the ring of the Unplaced is, by its angle in degrees. @returns {[number, number]} */
    ring(/** @type {number} */ degrees) {
      if (kind === "flat") return [((degrees % 360) / 360) * width, height - 6];
      const r = radius * RING;
      return [cx + r * Math.cos(degrees * RAD), cy - r * Math.sin(degrees * RAD)];
    },
    /** The place under a point of the screen, or undefined off the earth. */
    pick(/** @type {number} */ sx, /** @type {number} */ sy) {
      if (kind === "flat") {
        const lat = view.lat + (cy - sy) / scale;
        return Math.abs(lat) > 90 ? undefined : { lon: wrap(view.lon + (sx - cx) / scale), lat };
      }
      const [east, north] = [(sx - cx) / radius, (cy - sy) / radius];
      const flatness = east * east + north * north;
      if (flatness > 1) return undefined;
      const near = Math.sqrt(1 - flatness);
      const x = -sl * east - sp * cl * north + cp * cl * near;
      const y = cl * east - sp * sl * north + cp * sl * near;
      const z = cp * north + sp * near;
      return { lon: Math.atan2(y, x) / RAD, lat: Math.asin(Math.max(-1, Math.min(1, z))) / RAD };
    },
  };
}

/** @typedef {ReturnType<typeof projectionOf>} Projection */
