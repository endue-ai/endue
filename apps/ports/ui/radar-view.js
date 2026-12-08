// The radar on its canvas: it draws what the motion shows, and takes the pointer and the keys.
import { createMotion } from "./motion.js";
import { layout, markAt } from "./radar.js";
import { step } from "./radar-keys.js";
import { paint, paletteOf } from "./radar-paint.js";

/** The theme's slow motion in milliseconds; none when the person wants less of it. */
function slowOf(/** @type {Document} */ doc) {
  const root = doc.documentElement;
  if (root.dataset.motion === "reduce") return 0;
  const style = doc.defaultView?.getComputedStyle(root);
  return Number.parseFloat(style?.getPropertyValue("--desk-motion-slow") ?? "") || 0;
}

/**
 * @param {{
 *   doc: Document,
 *   app: Pick<ReturnType<typeof import("./app.js").createPorts>, "state" | "select">,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 *   clock: { now(): number },
 *   frames: import("./motion.js").Frames,
 *   context: (canvas: HTMLCanvasElement) => any,
 * }} deps
 */
export function mountRadar({ doc, app, say, clock, frames, context }) {
  const find = (/** @type {string} */ selector) =>
    /** @type {HTMLElement} */ (doc.querySelector(selector));
  const canvas = /** @type {HTMLCanvasElement} */ (find("#radar canvas"));
  const field = /** @type {HTMLElement} */ (canvas.parentElement);
  const [tip, said] = [find("#tip"), find("#said")];
  const { state } = app;
  let palette = paletteOf(doc.documentElement);
  let width = 0;
  let height = 0;
  /** The mark the keys are on, and the one under the pointer. @type {string | undefined} */
  let current;
  /** @type {string | undefined} */
  let under;
  const ctx = context(canvas);

  const motion = createMotion({ clock, frames, slow: () => slowOf(doc), draw });
  const placed = () => layout(state.shown, { width, height, now: clock.now() });
  const rowOf = (/** @type {string | undefined} */ id) => state.shown.find((row) => row.id === id);

  function scene() {
    const focused = doc.activeElement === canvas ? current : undefined;
    return { ...motion.scene(), current: under ?? focused, selected: state.selected };
  }

  function draw() {
    if (!ctx || width === 0 || height === 0) return;
    const ratio = Math.min(doc.defaultView?.devicePixelRatio || 1, 2);
    const ring = (/** @type {string} */ age) => say.t(`ring.${age}`);
    const sector = (/** @type {string | null} */ name) => name ?? say.project(null);
    paint(ctx, scene(), { palette, ratio, ring, sector });
  }

  /** Take the field's size; whether it is another than before. */
  function measure() {
    const [w, h] = [field.clientWidth, field.clientHeight];
    if (w === 0 || h === 0 || (w === width && h === height)) return false;
    [width, height] = [w, h];
    const ratio = Math.min(doc.defaultView?.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    return true;
  }

  /** Go to a mark by keyboard, and say it. */
  function go(/** @type {string | undefined} */ id) {
    current = id;
    const row = rowOf(id);
    said.textContent = row ? say.row(row, clock.now()) : "";
    draw();
  }

  function point(/** @type {string | undefined} */ id, x = 0, y = 0) {
    const row = rowOf(id);
    tip.hidden = !row;
    if (row) {
      tip.textContent = say.row(row, clock.now());
      // Beside the pointer, on the side with more room.
      tip.style.left = `${x}px`;
      tip.style.top = `${y}px`;
      tip.dataset.side = `${y < height / 2 ? "below" : "above"}-${x < width / 2 ? "right" : "left"}`;
    }
    if (id === under) return;
    under = id;
    canvas.style.cursor = row ? "pointer" : "";
    draw();
  }

  const at = (/** @type {MouseEvent} */ event) => {
    const box = canvas.getBoundingClientRect();
    const [x, y] = [event.clientX - box.left, event.clientY - box.top];
    return { id: markAt(motion.scene().marks, x, y), x, y };
  };
  canvas.addEventListener("pointermove", (event) => {
    const { id, x, y } = at(event);
    point(id, x, y);
  });
  canvas.addEventListener("pointerleave", () => point(undefined));
  canvas.addEventListener("click", (event) => {
    const { id } = at(event);
    if (id) current = id;
    app.select(id ?? null);
  });
  canvas.addEventListener("focus", () => go(rowOf(current) ? current : step(placed(), null, "")));
  canvas.addEventListener("blur", draw);
  canvas.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Enter" || event.key === " ") app.select(current ?? null);
    else if (/^(?:Arrow|Home$|End$)/.test(event.key)) go(step(placed(), current, event.key));
    else return;
    event.preventDefault();
  });

  const Observer = doc.defaultView?.ResizeObserver;
  const observer = Observer && new Observer(() => measure() && motion.place(placed()));
  observer?.observe(field);

  return {
    /** Show what the app holds now: a new sample with its motion, or the same one laid out anew. */
    show(sampled = false) {
      measure();
      if (sampled) motion.sample(placed(), state.arrived);
      else motion.place(placed());
    },
    draw,
    /** The theme or the language is another. */
    restyle() {
      palette = paletteOf(doc.documentElement);
      draw();
    },
    /** What the canvas shows. */
    scene: () => ({ ...scene(), current }),
    clear: motion.clear,
    rest: motion.stop,
    focus: () => canvas.focus(),
    close() {
      motion.stop();
      observer?.disconnect();
    },
  };
}
