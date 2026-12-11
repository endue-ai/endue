// Hand and keys on the globe: a drag turns it (or moves the flat map), the wheel zooms, a click picks;
// the arrow keys turn, + and - zoom.

/** How far a key turns, in degrees at the nearest zoom of 1. */
const TURN = 10;
const [NEAR, FAR] = [8, 0.6];
/** How far a press may move and still be a click, in CSS pixels. */
const STILL = 4;

/**
 * @param {{
 *   box: HTMLElement,
 *   look: import("./geo.js").View,
 *   degreesPerPixel: () => number,
 *   changed: () => void,
 *   pick: (x: number, y: number) => void,
 * }} deps `look` is changed in place
 */
export function attachInput({ box, look, degreesPerPixel, changed, pick }) {
  /** @type {{ x: number, y: number, moved: boolean } | null} */
  let press = null;
  const clampLat = (/** @type {number} */ lat) => Math.max(-80, Math.min(80, lat));
  const zoom = (/** @type {number} */ by) => {
    look.zoom = Math.max(FAR, Math.min(NEAR, look.zoom * by));
    changed();
  };
  const turn = (/** @type {number} */ lon, /** @type {number} */ lat) => {
    look.lon = ((((look.lon + lon + 180) % 360) + 360) % 360) - 180;
    look.lat = clampLat(look.lat + lat);
    changed();
  };
  const at = (/** @type {MouseEvent} */ event) => {
    const box_ = box.getBoundingClientRect();
    return [event.clientX - box_.left, event.clientY - box_.top];
  };

  box.addEventListener("pointerdown", (event) => {
    const e = /** @type {MouseEvent} */ (event);
    press = { x: e.clientX, y: e.clientY, moved: false };
    /** @type {any} */ (box).setPointerCapture?.(/** @type {any} */ (event).pointerId);
  });
  box.addEventListener("pointermove", (event) => {
    const e = /** @type {MouseEvent} */ (event);
    if (!press) return;
    const [dx, dy] = [e.clientX - press.x, e.clientY - press.y];
    if (!press.moved && Math.hypot(dx, dy) < STILL) return;
    press = { x: e.clientX, y: e.clientY, moved: true };
    const step = degreesPerPixel();
    turn(-dx * step, dy * step);
  });
  box.addEventListener("pointerup", (event) => {
    const e = /** @type {MouseEvent} */ (event);
    const was = press;
    press = null;
    if (was && !was.moved) {
      const [x, y] = at(e);
      pick(x ?? 0, y ?? 0);
    }
  });
  box.addEventListener("pointercancel", () => {
    press = null;
  });
  box.addEventListener(
    "wheel",
    (event) => {
      const e = /** @type {WheelEvent} */ (event);
      e.preventDefault();
      zoom(Math.exp(-e.deltaY * 0.0015));
    },
    { passive: false },
  );
  box.addEventListener("keydown", (event) => {
    const e = /** @type {KeyboardEvent} */ (event);
    const step = TURN / look.zoom;
    /** @type {Record<string, () => void>} */
    const keys = {
      ArrowLeft: () => turn(-step, 0),
      ArrowRight: () => turn(step, 0),
      ArrowUp: () => turn(0, step),
      ArrowDown: () => turn(0, -step),
      "+": () => zoom(1.25),
      "=": () => zoom(1.25),
      "-": () => zoom(0.8),
      _: () => zoom(0.8),
    };
    const act = keys[e.key];
    if (!act || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    act();
  });
}
