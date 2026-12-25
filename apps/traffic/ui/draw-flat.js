// The flat map on a 2D canvas, where there is neither WebGPU nor WebGL2: the same scene, the earth
// drawn equirectangular, arcs gathered into a few paths by colour, alpha and width. And the owners'
// letters, which the GPU drawings put on a 2D canvas over theirs.
import { SEGMENTS } from "./mesh.js";

/** @typedef {{ charts: string[], ink: string, line: string, muted: string, font: string }} Css */

/**
 * Text at the arcs' far ends.
 * @param {CanvasRenderingContext2D} ctx @param {import("./mesh.js").Label[]} labels @param {Css} css
 * @param {number} px device pixels a CSS pixel
 */
export function drawLabels(ctx, labels, css, px) {
  ctx.globalAlpha = 1;
  ctx.font = css.font.replace(/(\d+(\.\d+)?)px/, (_, n) => `${Number(n) * px}px`);
  ctx.textBaseline = "bottom";
  for (const label of labels) {
    ctx.fillStyle =
      label.colour < 0 ? css.ink : (css.charts[label.colour % css.charts.length] ?? css.ink);
    ctx.fillText(label.text, label.x, label.y);
  }
}

/** @param {CanvasRenderingContext2D} ctx */
export function flatDrawing(ctx) {
  return {
    mode: /** @type {const} */ ("flat"),
    /**
     * @param {import("./scene.js").Scene} scene @param {import("./geo.js").Projection} at
     * @param {import("./outline.js").Outline} outline @param {Css} css
     * @param {{ width: number, height: number, ratio: number, now: number }} frame
     */
    draw(scene, at, outline, css, frame) {
      const { width, height, ratio: px } = frame;
      let steps = 0;
      ctx.clearRect(0, 0, width, height);
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.globalAlpha = 1;
      ctx.beginPath();
      for (const { rings } of outline.countries)
        for (const ring of rings)
          for (let i = 0; i < ring.length; i += 2) {
            const [x, y] = at.point(ring[i] ?? 0, ring[i + 1] ?? 0);
            const [bx] = i === 0 ? [x] : at.point(ring[i - 2] ?? 0, ring[i - 1] ?? 0);
            // A ring that crosses the map's edge starts again on the other side.
            if (i === 0 || Math.abs(x - bx) > width / 2) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
      ctx.strokeStyle = css.line;
      ctx.lineWidth = px;
      ctx.stroke();

      /** @type {Map<string, { colour: string, alpha: number, width: number, points: Array<Array<[number, number, boolean]>> }>} */
      const paths = new Map();
      /** @type {Map<string, { colour: string, alpha: number, dots: Array<[number, number, number]> }>} */
      const dots = new Map();
      const colourOf = (/** @type {number} */ n, /** @type {boolean} */ marked) =>
        marked ? css.ink : (css.charts[n % css.charts.length] ?? css.ink);
      /** @type {import("./mesh.js").Label[]} */
      const labels = [];
      for (const arc of scene.arcs) {
        steps += 1;
        const marked = arc.chosen || arc.lit;
        const colour = colourOf(arc.colour, marked);
        const [alpha, w] = [
          Math.round(arc.alpha * 8) / 8,
          Math.round((arc.width + (marked ? 1.5 : 0)) * 2) / 2,
        ];
        const key = `${colour}|${alpha}|${w}`;
        const points = at.arc(arc.from, arc.to, SEGMENTS);
        const path = paths.get(key) ?? { colour, alpha, width: w * px, points: [] };
        path.points.push(points);
        paths.set(key, path);
        const dotted = dots.get(`${colour}|${alpha}`) ?? { colour, alpha, dots: [] };
        for (let p = 0; p < arc.pulses; p++) {
          const phase = ((((frame.now / 1000) * arc.pace + p / arc.pulses + arc.seed) % 1) + 1) % 1;
          const point = points[Math.round((arc.direction === 1 ? phase : 1 - phase) * SEGMENTS)];
          if (point) dotted.dots.push([point[0], point[1], (w + 1.5) * px]);
        }
        const end = points[points.length - 1];
        if (end) {
          dotted.dots.push([end[0], end[1], 2 * px]);
          labels.push({
            text: arc.letters,
            x: end[0] + 5 * px,
            y: end[1] - 5 * px,
            colour: marked ? -1 : arc.colour,
          });
        }
        dots.set(`${colour}|${alpha}`, dotted);
      }
      for (const mark of scene.marks) {
        steps += 1;
        const [x, y] = at.ring(mark.angle);
        const marked = mark.chosen || mark.lit;
        const colour = colourOf(mark.colour, marked);
        const dotted = dots.get(`${colour}|1`) ?? { colour, alpha: 1, dots: [] };
        dotted.dots.push([x, y, (marked ? 4 : 3) * px]);
        dots.set(`${colour}|1`, dotted);
      }
      for (const { colour, alpha, width: w, points: all } of paths.values()) {
        ctx.beginPath();
        for (const points of all)
          for (const [i, [x, y]] of points.entries()) {
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
        Object.assign(ctx, { strokeStyle: colour, globalAlpha: alpha, lineWidth: w });
        ctx.stroke();
      }
      for (const { colour, alpha, dots: all } of dots.values()) {
        ctx.beginPath();
        for (const [x, y, r] of all) ctx.rect(x - r, y - r, r * 2, r * 2);
        Object.assign(ctx, { fillStyle: colour, globalAlpha: alpha });
        ctx.fill();
      }
      for (const ring of scene.rings) {
        steps += 1;
        const [x, y] = ring.at ? at.point(ring.at[0], ring.at[1]) : at.ring(ring.angle);
        ctx.beginPath();
        ctx.arc(x, y, (4 + 18 * ring.age) * px, 0, Math.PI * 2);
        Object.assign(ctx, {
          strokeStyle: css.ink,
          globalAlpha: 1 - ring.age,
          lineWidth: 1.5 * px,
        });
        ctx.stroke();
      }
      const [hx, hy] = at.point(scene.home.lon, scene.home.lat);
      Object.assign(ctx, { fillStyle: scene.home.picked ? css.ink : css.muted, globalAlpha: 1 });
      ctx.fillRect(hx - 3 * px, hy - 3 * px, 6 * px, 6 * px);
      drawLabels(ctx, labels, css, px);
      return { steps };
    },
  };
}
