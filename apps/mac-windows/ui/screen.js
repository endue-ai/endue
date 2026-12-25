// From the desk's page to the Mac's screen: the desk's window (computer.windows marks it desk) holds
// the page at its bottom, under its title bar, so a box on the page lies on the screen at the
// window's left and the page's top, scaled by how many points a CSS pixel is. Pure.

/**
 * @typedef {import("./windows.js").MacWindow} MacWindow
 * @typedef {import("./windows.js").Frame} Frame
 * @typedef {{ x: number, y: number, w: number, h: number, page: { w: number, h: number } }} Body
 */

/** A window's border and title bar on the desk, in CSS pixels (desk-wm `host/tabs.rs`). */
export const CHROME = { side: 1, top: 37 };
/** The most of the page a picture window takes when it opens. */
const ROOM = 0.9;

/**
 * The desk's window that shows the page: the largest normal window of the desk on screen.
 * @param {readonly MacWindow[]} windows
 */
export function deskWindowOf(windows) {
  let best;
  for (const window of windows) {
    if (!window.desk || window.layer !== 0 || !window.onScreen) continue;
    const area = window.bounds.width * window.bounds.height;
    if (!best || area > best.bounds.width * best.bounds.height) best = window;
  }
  return best;
}

/** How many points of the screen one CSS pixel of the page is. */
export const scaleOf = (/** @type {Body["page"]} */ page, /** @type {MacWindow} */ desk) =>
  page.w > 0 ? desk.bounds.width / page.w : 1;

/**
 * Where a box of the page is on the screen, in points.
 * @param {Body} body
 * @param {MacWindow} desk
 * @returns {Frame}
 */
export function toScreen(body, desk) {
  const scale = scaleOf(body.page, desk);
  const { x, y, height } = desk.bounds;
  const top = y + height - body.page.h * scale;
  return {
    x: Math.round(x + body.x * scale),
    y: Math.round(top + body.y * scale),
    width: Math.round(body.w * scale),
    height: Math.round(body.h * scale),
  };
}

/**
 * The size a picture window takes on the desk, its chrome and the page's strip under the picture
 * with it, so the picture is the Mac window's own size; no more than most of the page.
 * @param {Frame} bounds the Mac window's frame, in points
 * @param {Body["page"]} page
 * @param {MacWindow} desk
 * @param {number} [strip] the page's own height under the picture, in CSS pixels
 */
export function windowSize(bounds, page, desk, strip = 0) {
  const scale = scaleOf(page, desk);
  let w = bounds.width / scale;
  let h = bounds.height / scale;
  const room = {
    w: page.w * ROOM - 2 * CHROME.side,
    h: page.h * ROOM - CHROME.top - CHROME.side - strip,
  };
  const fit = Math.min(1, room.w / w, room.h / h);
  w *= fit;
  h *= fit;
  return {
    w: Math.round(w + 2 * CHROME.side),
    h: Math.round(h + CHROME.top + CHROME.side + strip),
  };
}

/**
 * Where a picture of `natural` size is drawn in `box` when it fits inside it, keeping its shape
 * (CSS object-fit: contain): the box itself before the picture is known.
 * @param {{ x: number, y: number, w: number, h: number }} box
 * @param {{ w: number, h: number } | undefined} natural
 */
export function containOf(box, natural) {
  if (!natural || natural.w <= 0 || natural.h <= 0 || box.w <= 0 || box.h <= 0) return box;
  const k = Math.min(box.w / natural.w, box.h / natural.h);
  const w = natural.w * k;
  const h = natural.h * k;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

/**
 * A box of this page, in its CSS pixels, as a box of the desk's page: the page is the body of its
 * desk window (`desk.windows.body`), drawn at the desk's zoom.
 * @param {{ x: number, y: number, w: number, h: number }} box
 * @param {Body} body
 * @param {{ w: number, h: number }} inner this page's size
 * @returns {Body}
 */
export function onDesk(box, body, inner) {
  const kx = inner.w > 0 ? body.w / inner.w : 1;
  const ky = inner.h > 0 ? body.h / inner.h : 1;
  return {
    x: body.x + box.x * kx,
    y: body.y + box.y * ky,
    w: box.w * kx,
    h: box.h * ky,
    page: body.page,
  };
}
