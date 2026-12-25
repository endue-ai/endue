// How the globe is drawn, chosen once at load: WebGPU, else WebGL2, else the flat map on a 2D canvas,
// each on a canvas of its own; with none of them the list alone holds everything. The theme's chart
// colours are read from its tokens.
import { drawLabels, flatDrawing } from "./draw-flat.js";
import { glDrawing } from "./draw-gl.js";
import { gpuDrawing } from "./draw-gpu.js";
import { projectionOf } from "./geo.js";
import { createMesh } from "./mesh.js";

/** The chart colours that reach 3:1 as marks in both schemes, in the owners' order (ADR 0325). */
export const CHARTS = [1, 8, 5, 6, 4, 9, 7, 10];

/**
 * What the window is given to draw with: `navigator.gpu` where there is one, and a canvas's context.
 * @typedef {{ gpu?: any, context: (canvas: HTMLCanvasElement, kind: string) => any }} Graphics
 * @typedef {"webgpu" | "webgl2" | "flat" | "none"} Mode
 */

/** A colour of the theme as four numbers from 0 to 1. @returns {[number, number, number, number]} */
export function rgbaOf(/** @type {string} */ css) {
  const hex = /^#([0-9a-f]{3,8})$/i.exec(css.trim())?.[1];
  if (hex && [3, 4, 6, 8].includes(hex.length)) {
    const wide = hex.length <= 4 ? [...hex].map((c) => c + c).join("") : hex;
    const [r = 0, g = 0, b = 0, a = 255] = (wide.match(/../g) ?? []).map((two) =>
      Number.parseInt(two, 16),
    );
    return [r / 255, g / 255, b / 255, a / 255];
  }
  const parts = /^rgba?\(([^)]+)\)$/i
    .exec(css.trim())?.[1]
    ?.split(/[\s,/]+/)
    .filter(Boolean);
  if (parts && parts.length >= 3) {
    const [r = 0, g = 0, b = 0] = parts.slice(0, 3).map(Number);
    const alpha = parts[3]?.endsWith("%")
      ? Number.parseFloat(parts[3]) / 100
      : Number(parts[3] ?? 1);
    return [r / 255, g / 255, b / 255, Number.isFinite(alpha) ? alpha : 1];
  }
  return [0.5, 0.5, 0.5, 1];
}

/** The theme's colours for the globe, as CSS and as numbers. @param {Element} node */
export function paletteOf(node) {
  const style = node.ownerDocument.defaultView?.getComputedStyle(node);
  const token = (/** @type {string} */ name) => style?.getPropertyValue(name).trim() ?? "";
  const css = {
    charts: CHARTS.map((n) => token(`--desk-chart-${n}`)),
    ink: token("--desk-primary"),
    line: token("--desk-border"),
    muted: token("--desk-text-muted"),
    font: `600 ${token("--desk-text-2xs") || "10px"} ${token("--desk-font-sans")}`.trim(),
  };
  const rgba = {
    charts: css.charts.map(rgbaOf),
    ...{ ink: rgbaOf(css.ink), line: rgbaOf(css.line), muted: rgbaOf(css.muted) },
  };
  return { css, rgba };
}

/**
 * Make the drawing: try each way on a canvas of its own, in `box`.
 * @param {HTMLElement} box @param {Graphics} graphics
 */
export async function drawingFor(box, graphics) {
  const doc = box.ownerDocument;
  const canvas = () => {
    const made = doc.createElement("canvas");
    made.className = "globe-canvas";
    made.setAttribute("aria-hidden", "true");
    return made;
  };
  /** @type {any} */
  let drawing;
  let main = canvas();
  if (graphics.gpu)
    drawing = await gpuDrawing(main, graphics.gpu, graphics.context).catch(() => undefined);
  if (!drawing) {
    main = canvas();
    const gl = graphics.context(main, "webgl2");
    drawing = gl ? glDrawing(gl) : undefined;
  }
  if (!drawing) {
    main = canvas();
    const ctx = graphics.context(main, "2d");
    drawing = ctx ? flatDrawing(ctx) : undefined;
  }
  /** @type {Mode} */
  const mode = drawing?.mode ?? "none";
  const gpu = mode === "webgpu" || mode === "webgl2";
  const over = gpu ? canvas() : undefined;
  const text = over ? graphics.context(over, "2d") : undefined;
  box.replaceChildren(...(drawing ? [main] : []), ...(over ? [over] : []));
  const mesh = createMesh();

  /** The canvas's size in device pixels. */
  function size() {
    const ratio = doc.defaultView?.devicePixelRatio || 1;
    const [w, h] = [box.clientWidth || 640, box.clientHeight || 480];
    const [width, height] = [Math.round(w * ratio), Math.round(h * ratio)];
    for (const one of [main, over]) {
      if (!one || (one.width === width && one.height === height)) continue;
      one.width = width;
      one.height = height;
    }
    return { width, height, ratio, css: { width: w, height: h } };
  }

  return {
    mode,
    kind: /** @type {import("./geo.js").Kind} */ (gpu ? "globe" : "flat"),
    /** The projection of the view on the screen now, in CSS pixels. @param {import("./geo.js").View} view */
    projection(view) {
      const { css } = size();
      return projectionOf(gpu ? "globe" : "flat", view, css.width, css.height);
    },
    /**
     * Draw a frame. @param {import("./scene.js").Scene} scene @param {import("./geo.js").View} view
     * @param {import("./outline.js").Outline} outline @param {number} now
     */
    frame(scene, view, outline, now) {
      if (!drawing) return { steps: scene.steps, vertices: 0 };
      const { width, height, ratio } = size();
      const at = projectionOf(gpu ? "globe" : "flat", view, width, height);
      const palette = paletteOf(box);
      const frame = { width, height, ratio, now };
      if (!gpu) {
        const { steps } = drawing.draw(scene, at, outline, palette.css, frame);
        return { steps: scene.steps + steps, vertices: 0 };
      }
      const built = mesh.build(scene, at, outline, palette.rgba, frame);
      drawing.draw(built);
      if (text) {
        text.clearRect(0, 0, width, height);
        drawLabels(text, built.labels, palette.css, ratio);
      }
      return { steps: scene.steps + built.steps, vertices: built.vertices };
    },
  };
}

/** @typedef {Awaited<ReturnType<typeof drawingFor>>} Drawing */
