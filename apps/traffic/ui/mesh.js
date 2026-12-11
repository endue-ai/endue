// A frame of the globe as one list of coloured triangles, for WebGPU and WebGL2 to draw in one call:
// the coasts and borders, the arcs with their pulses, the marks of the Unplaced and the rings of the
// New. The owners' letters at the arcs' far ends are text, drawn on the 2D canvas over it. One pass
// over the scene: the steps grow with the arcs, the draw calls do not.
/** Values a vertex: x and y in clip space, then red, green, blue and alpha. */
export const STRIDE = 6;
/** Points an arc is drawn with. */
export const SEGMENTS = 20;

/** @typedef {[number, number, number, number]} Rgba */
/** @typedef {{ charts: Rgba[], ink: Rgba, line: Rgba, muted: Rgba }} Colours */
/** @typedef {{ text: string, x: number, y: number, colour: number }} Label */

/** A growing buffer of vertices, kept from frame to frame. */
export function createMesh() {
  let data = new Float32Array(STRIDE * 6 * 4096);
  let size = 0;
  let [width, height] = [1, 1];

  function grow(/** @type {number} */ more) {
    if (size + more <= data.length) return;
    let length = data.length * 2;
    while (length < size + more) length *= 2;
    const next = new Float32Array(length);
    next.set(data.subarray(0, size));
    data = next;
  }

  /** A vertex at a point of the screen. @param {Rgba} c */
  function vertex(/** @type {number} */ x, /** @type {number} */ y, c, alpha = 1) {
    data[size++] = (x / width) * 2 - 1;
    data[size++] = 1 - (y / height) * 2;
    data[size++] = c[0];
    data[size++] = c[1];
    data[size++] = c[2];
    data[size++] = c[3] * alpha;
  }

  /** A line from one point to another as two triangles. @param {Rgba} c */
  function line(
    /** @type {number} */ x1,
    /** @type {number} */ y1,
    /** @type {number} */ x2,
    /** @type {number} */ y2,
    /** @type {number} */ w,
    c,
    alpha = 1,
  ) {
    const length = Math.hypot(x2 - x1, y2 - y1) || 1;
    const [nx, ny] = [(-(y2 - y1) / length) * (w / 2), ((x2 - x1) / length) * (w / 2)];
    grow(STRIDE * 6);
    vertex(x1 + nx, y1 + ny, c, alpha);
    vertex(x2 + nx, y2 + ny, c, alpha);
    vertex(x1 - nx, y1 - ny, c, alpha);
    vertex(x1 - nx, y1 - ny, c, alpha);
    vertex(x2 + nx, y2 + ny, c, alpha);
    vertex(x2 - nx, y2 - ny, c, alpha);
  }

  /** A square around a point. @param {Rgba} c */
  function dot(
    /** @type {number} */ x,
    /** @type {number} */ y,
    /** @type {number} */ r,
    c,
    alpha = 1,
  ) {
    line(x - r, y, x + r, y, r * 2, c, alpha);
  }

  /** A circle's outline. @param {Rgba} c */
  function circle(
    /** @type {number} */ x,
    /** @type {number} */ y,
    /** @type {number} */ r,
    /** @type {number} */ w,
    c,
    alpha = 1,
    sides = 24,
  ) {
    for (let at = 0; at < sides; at++) {
      const [a, b] = [(at / sides) * Math.PI * 2, ((at + 1) / sides) * Math.PI * 2];
      line(
        x + r * Math.cos(a),
        y + r * Math.sin(a),
        x + r * Math.cos(b),
        y + r * Math.sin(b),
        w,
        c,
        alpha,
      );
    }
  }

  return {
    /**
     * Build a frame. `ratio` is device pixels a CSS pixel.
     * @param {import("./scene.js").Scene} scene @param {import("./geo.js").Projection} at
     * @param {import("./outline.js").Outline} outline @param {Colours} colours
     * @param {{ width: number, height: number, ratio: number, now: number }} frame
     */
    build(scene, at, outline, colours, frame) {
      [width, height, size] = [frame.width, frame.height, 0];
      const px = frame.ratio;
      let steps = 0;
      const [cx, cy] = at.centre;
      circle(cx, cy, at.radius, px, colours.line, 1, 96);
      for (const { rings } of outline.countries)
        for (const ring of rings) {
          let before = at.point(ring[0] ?? 0, ring[1] ?? 0);
          for (let i = 2; i < ring.length; i += 2) {
            const next = at.point(ring[i] ?? 0, ring[i + 1] ?? 0);
            if (before[2] && next[2])
              line(before[0], before[1], next[0], next[1], px, colours.line);
            before = next;
          }
        }
      /** @type {Label[]} */
      const labels = [];
      const last = scene.arcs.filter((arc) => arc.chosen || arc.lit);
      for (const arc of [...scene.arcs.filter((one) => !one.chosen && !one.lit), ...last]) {
        steps += 1;
        const points = at.arc(arc.from, arc.to, SEGMENTS);
        const marked = arc.chosen || arc.lit;
        const c = marked
          ? colours.ink
          : (colours.charts[arc.colour % colours.charts.length] ?? colours.ink);
        const w = (arc.width + (marked ? 1.5 : 0)) * px;
        for (let i = 1; i < points.length; i++) {
          const [a, b] = [points[i - 1], points[i]];
          if (a && b && a[2] && b[2]) line(a[0], a[1], b[0], b[1], w, c, arc.alpha);
        }
        for (let p = 0; p < arc.pulses; p++) {
          const phase = ((((frame.now / 1000) * arc.pace + p / arc.pulses + arc.seed) % 1) + 1) % 1;
          const along = arc.direction === 1 ? phase : 1 - phase;
          const point = points[Math.round(along * SEGMENTS)];
          if (point?.[2]) dot(point[0], point[1], w + 1.5 * px, c, arc.alpha);
        }
        const end = points[points.length - 1];
        if (end?.[2]) {
          dot(end[0], end[1], 2 * px, c, arc.alpha);
          labels.push({
            text: arc.letters,
            x: end[0] + 5 * px,
            y: end[1] - 5 * px,
            colour: marked ? -1 : arc.colour,
          });
        }
      }
      for (const mark of scene.marks) {
        steps += 1;
        const [x, y] = at.ring(mark.angle);
        const marked = mark.chosen || mark.lit;
        const c = marked
          ? colours.ink
          : (colours.charts[mark.colour % colours.charts.length] ?? colours.ink);
        dot(x, y, (marked ? 4 : 3) * px, c);
      }
      for (const ring of scene.rings) {
        steps += 1;
        const [x, y] = ring.at ? at.point(ring.at[0], ring.at[1]) : at.ring(ring.angle);
        circle(x, y, (4 + 18 * ring.age) * px, 1.5 * px, colours.ink, 1 - ring.age);
      }
      const home = at.point(scene.home.lon, scene.home.lat);
      if (home[2]) dot(home[0], home[1], 3 * px, scene.home.picked ? colours.ink : colours.muted);
      return { data: data.subarray(0, size), vertices: size / STRIDE, labels, steps };
    },
  };
}
