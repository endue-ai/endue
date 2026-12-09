// The zoom steps, and the zoom at which the widest page fills the desk.

const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
const PX = 96 / 72;

/** The next step up (1) or down (-1) from `zoom`; `zoom` itself at the end of the steps. */
export function nextZoom(/** @type {number} */ zoom, /** @type {1 | -1} */ step) {
  const next =
    step > 0
      ? ZOOMS.find((z) => z > zoom + 0.001)
      : [...ZOOMS].reverse().find((z) => z < zoom - 0.001);
  return next ?? zoom;
}

/**
 * The zoom at which the widest page fills the desk, or undefined before layout.
 * @param {Document} doc
 * @param {HTMLElement} desk
 * @param {HTMLElement} sheet
 * @param {import("../model.js").DocModel | null} model
 */
export function fitZoomOf(doc, desk, sheet, model) {
  const widest = Math.max(...(model?.sections ?? []).map((s) => s.width), 0);
  if (!widest || desk.clientWidth === 0) return undefined;
  // The sheet's padding is narrower in a narrow page (style.css).
  const pad = Number.parseFloat(doc.defaultView?.getComputedStyle(sheet).paddingLeft ?? "") || 24;
  return (desk.clientWidth - 2 * pad) / (widest * PX);
}
