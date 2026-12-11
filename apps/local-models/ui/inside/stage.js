// The view itself: the scene drawn in the mode the page has (WebGPU, else WebGL2, else the flat
// diagram), turned by a drag or the arrow keys, brought closer by the wheel or + and -, a part found
// under a click. It draws through `frames`: only while something moves or a hand is on it.
import { createCamera } from "./camera.js";
import { createFlat } from "./flat.js";
import { createFrames } from "./frames.js";
import { createGl } from "./gl.js";
import { createGpu } from "./gpu.js";
import { liveInstances, partInstances } from "./instances.js";
import { layoutOf, liveBoxes } from "./layout.js";
import { cssColors, readPalette, watchTheme } from "./palette.js";

/**
 * @typedef {import("./parts.js").Scene} Scene
 * @typedef {import("./parts.js").Part} Part
 * @typedef {"gpu" | "gl" | "flat"} Mode
 * @typedef {{
 *   gpu?: import("./gpu.js").Gpu,
 *   context?: (canvas: HTMLCanvasElement, kind: "webgpu" | "webgl2") => any,
 *   colors?: (css: string) => import("./instances.js").Rgb,
 * }} Caps What the page can draw with; a test gives stand-ins, or none to force the flat diagram.
 * @typedef {{ tokens: number, fill: number, lit?: string }} Shown
 */

/** The page's own: navigator.gpu where there is one, and the canvas's contexts. @returns {Caps} */
export const pageCaps = () => ({
  gpu: /** @type {any} */ (globalThis.navigator)?.gpu,
  context: (canvas, kind) => canvas.getContext(kind),
});

/** A renderer for the first mode that works, the canvas it draws on, and its mode. @param {Caps} caps */
async function rendererOf(caps) {
  if (caps.gpu && caps.context) {
    const canvas = document.createElement("canvas");
    const context = caps.context(canvas, "webgpu");
    if (context) {
      const r = await createGpu(caps.gpu, context).catch(() => undefined);
      if (r) return { mode: /** @type {Mode} */ ("gpu"), canvas, renderer: r };
    }
  }
  if (caps.context) {
    const canvas = document.createElement("canvas");
    const gl = caps.context(canvas, "webgl2");
    if (gl) {
      try {
        return { mode: /** @type {Mode} */ ("gl"), canvas, renderer: createGl(gl) };
      } catch {}
    }
  }
  return { mode: /** @type {Mode} */ ("flat") };
}

/**
 * @param {Scene} scene
 * @param {{
 *   caps: Caps,
 *   mode?: Mode,
 *   clock: { now(): number },
 *   frame: (fn: () => void) => unknown,
 *   hidden: () => boolean,
 *   pace: import("./pace.js").Pace,
 *   shown: () => Shown,
 *   label: string,
 *   name: (part: Part) => string,
 *   onPick: (part: Part) => void,
 *   onDraw?: () => void,
 * }} o `mode` keeps the mode an earlier stage found; `onDraw` runs with each drawn frame.
 */
export async function createStage(scene, o) {
  const found =
    o.mode === "flat"
      ? { mode: /** @type {Mode} */ ("flat") }
      : await rendererOf(o.mode === "gl" ? { ...o.caps, gpu: undefined } : o.caps);
  const layout = layoutOf(scene);
  const camera = createCamera(layout);
  const toRgb = found.renderer
    ? (o.caps.colors ?? cssColors(document))
    : () => /** @type {import("./instances.js").Rgb} */ ([0, 0, 0]);
  let palette = readPalette(document.documentElement, toRgb);
  /** @type {[string | undefined, ReturnType<typeof partInstances>] | undefined} */
  let parts;
  let calls = 0;
  let aspect = 1;
  const flat = found.renderer ? undefined : createFlat(scene, { onPick: o.onPick, name: o.name });
  const el = flat?.el ?? /** @type {HTMLCanvasElement} */ (found.canvas);

  function draw() {
    const { tokens, fill, lit } = o.shown();
    const climbing = o.pace.climbing();
    const flow = o.pace.flow();
    if (flat) calls = flat.draw({ climbing, flow, fill, lit });
    else if (found.renderer) {
      if (!parts || parts[0] !== lit) parts = [lit, partInstances(layout, palette, lit)];
      const moving = liveInstances(liveBoxes(layout, { tokens, fill, climbing, flow }), palette);
      calls = found.renderer.draw({ ...parts[1], ...moving }, camera.matrix(aspect));
    }
    o.onDraw?.();
  }
  const frames = createFrames({
    clock: o.clock,
    frame: o.frame,
    hidden: o.hidden,
    moving: () => o.pace.moving(),
    draw,
  });
  const offTheme = watchTheme(document.documentElement, () => {
    palette = readPalette(document.documentElement, toRgb);
    parts = undefined;
    frames.change();
  });

  /** @param {number} w @param {number} h */
  function resize(w, h) {
    if (!found.canvas || !found.renderer || !w || !h) return;
    const ratio = globalThis.devicePixelRatio || 1;
    found.canvas.width = Math.round(w * ratio);
    found.canvas.height = Math.round(h * ratio);
    aspect = w / h;
    found.renderer.resize(found.canvas.width, found.canvas.height);
    frames.change();
  }
  const sizes = globalThis.ResizeObserver
    ? new ResizeObserver(([entry]) => resize(entry.contentRect.width, entry.contentRect.height))
    : undefined;

  if (found.canvas) {
    const canvas = found.canvas;
    sizes?.observe(canvas);
    Object.assign(canvas, { tabIndex: 0, className: "lm-in-canvas" });
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", o.label);
    /** @type {{ x: number, y: number, moved: number } | undefined} */
    let drag;
    canvas.addEventListener("pointerdown", (e) => {
      drag = { x: e.clientX, y: e.clientY, moved: 0 };
      canvas.setPointerCapture?.(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag = { x: e.clientX, y: e.clientY, moved: drag.moved + Math.abs(dx) + Math.abs(dy) };
      camera.orbit(dx, dy);
      frames.touch();
    });
    canvas.addEventListener("pointerup", (e) => {
      const was = drag;
      drag = undefined;
      if (!was || was.moved > 4) return;
      const r = canvas.getBoundingClientRect();
      const part = camera.pick(
        ((e.clientX - r.left) / r.width) * 2 - 1,
        1 - ((e.clientY - r.top) / r.height) * 2,
        aspect,
      );
      if (part) o.onPick(part);
    });
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        camera.zoom(Math.exp(e.deltaY * 0.001));
        frames.touch();
      },
      { passive: false },
    );
    canvas.addEventListener("keydown", (e) => {
      const turn = {
        ArrowLeft: [-24, 0],
        ArrowRight: [24, 0],
        ArrowUp: [0, -24],
        ArrowDown: [0, 24],
      }[e.key];
      const zoom = { "+": 0.85, "=": 0.85, "-": 1.18 }[e.key];
      if (!turn && !zoom) return;
      e.preventDefault();
      if (turn) camera.orbit(turn[0], turn[1]);
      if (zoom) camera.zoom(zoom);
      frames.touch();
    });
  }

  return {
    el,
    mode: found.mode,
    /** Something shown changed: one draw, and frames while it moves. */
    change: frames.change,
    touch: frames.touch,
    shown: frames.shown,
    /** How many draw calls the last frame made. */
    calls: () => calls,
    /** The flat diagram's part ids, in its order; none in a GPU mode. */
    ids: () => flat?.ids() ?? [],
    resize,
    close() {
      frames.close();
      offTheme();
      sizes?.disconnect();
      found.renderer?.close();
      flat?.close();
      el.remove();
    },
  };
}

/** @typedef {Awaited<ReturnType<typeof createStage>>} Stage */
