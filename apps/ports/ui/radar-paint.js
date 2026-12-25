// Draws one scene of the radar on a 2D context, in the theme's colours.
import { HOLLOW, SHAPES } from "./marks.js";

const TURN = 2 * Math.PI;

/** The values the radar is drawn with, as the theme sets them now. @param {Element} root */
export function paletteOf(root) {
  const style = root.ownerDocument.defaultView?.getComputedStyle(root);
  const value = (/** @type {string} */ name) => style?.getPropertyValue(name).trim() ?? "";
  return {
    ...{
      card: value("--desk-card"),
      text: value("--desk-text"),
      muted: value("--desk-text-muted"),
    },
    ...{ line: value("--desk-border"), rim: value("--desk-input"), ring: value("--desk-ring") },
    warning: value("--desk-warning-text"),
    font: `${value("--desk-text-2xs")} ${value("--desk-font-sans")}`,
    kinds: Object.fromEntries(Object.keys(SHAPES).map((kind) => [kind, value(`--port-${kind}`)])),
  };
}

/**
 * @typedef {ReturnType<typeof paletteOf>} Palette
 * @typedef {ReturnType<ReturnType<typeof import("./motion.js").createMotion>["scene"]>} Scene
 */

/**
 * @param {any} ctx a CanvasRenderingContext2D
 * @param {Scene & { current?: string | null, selected?: string | null }} scene `current` is the mark
 *   the keys or the pointer are on
 * @param {{ palette: Palette, ratio: number, ring: (age: string) => string,
 *   sector: (project: string | null) => string }} how the words of a ring and a sector, and the
 *   screen's pixels to one of the page's
 */
export function paint(ctx, scene, { palette, ratio, ring, sector }) {
  const { layout, marks, sweep, rings, current, selected } = scene;
  if (!layout) return;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, layout.width, layout.height);
  ctx.font = palette.font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  field(ctx, layout, palette);
  if (sweep !== null) turn(ctx, layout, sweep, palette);
  for (const { age, distance } of layout.rings)
    word(ctx, ring(age), layout.x, layout.y - distance * layout.radius, 80, palette);
  for (const one of rings) {
    ctx.globalAlpha = 1 - one.over;
    circle(ctx, one, one.size + 28 * one.over, palette.kinds[one.row.owner.kind], 2);
    ctx.globalAlpha = 1;
  }
  for (const mark of marks) draw(ctx, mark, palette);
  ctx.fillStyle = palette.muted;
  for (const { row, x, y, label } of marks)
    if (label) ctx.fillText(String(row.port), x + label.x, y + label.y);
  for (const mark of marks) {
    if (mark.id === selected) circle(ctx, mark, mark.size + 5, palette.ring, 2);
    else if (mark.id === current) circle(ctx, mark, mark.size + 5, palette.ring, 1);
  }
  names(ctx, layout, sector, palette);
}

/** A circle's line around a point. */
function circle(ctx, { x, y }, radius, color, width) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TURN);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

/** The field: a ring for each age, the rim, and a line between two sectors. */
function field(ctx, { x, y, radius, rings, sectors }, { line, rim }) {
  for (const { distance } of rings) circle(ctx, { x, y }, distance * radius, line, 1);
  circle(ctx, { x, y }, radius, rim, 1);
  if (sectors.length < 2) return;
  ctx.beginPath();
  for (const { from } of sectors) {
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(from) * radius, y + Math.sin(from) * radius);
  }
  ctx.strokeStyle = line;
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** The sweep: a line that turns, with a light that fades behind it. */
function turn(ctx, { x, y, radius }, angle, { text }) {
  const slice = TURN / 72;
  ctx.fillStyle = text;
  for (let at = 0; at < 12; at += 1) {
    ctx.globalAlpha = 0.09 * (1 - at / 12);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, radius, angle - slice * (at + 1), angle - slice * at);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** One listener's mark: its owner's shape, with a dashed line around what was left behind. */
function draw(ctx, { x, y, size, row }, { kinds, card, warning }) {
  const { kind } = row.owner;
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  for (const [px = 0, py = 0] of SHAPES[kind] ?? []) ctx.lineTo(px * size, py * size);
  if (SHAPES[kind]?.length) ctx.closePath();
  else ctx.arc(0, 0, size, 0, TURN);
  const hollow = HOLLOW.has(kind);
  ctx.fillStyle = hollow ? card : kinds[kind];
  ctx.lineWidth = 2;
  if (hollow) ctx.fill();
  // A line in the page's colour parts two marks that touch.
  ctx.strokeStyle = hollow ? kinds[kind] : card;
  ctx.stroke();
  if (!hollow) ctx.fill();
  if (row.left) {
    ctx.beginPath();
    ctx.setLineDash([4, 3]);
    ctx.arc(0, 0, size + 5, 0, TURN);
    ctx.strokeStyle = warning;
    ctx.stroke();
  }
  ctx.restore();
}

/** A word on the page's colour, so that a line behind it does not cross it. */
function word(ctx, text, x, y, room, { card, muted }) {
  const fitted = cut(ctx, text, room);
  const width = ctx.measureText(fitted).width + 8;
  ctx.fillStyle = card;
  ctx.fillRect(x - width / 2, y - 8, width, 16);
  ctx.fillStyle = muted;
  ctx.fillText(fitted, x, y);
}

/** As much of a text as there is room for. */
function cut(ctx, text, room) {
  if (ctx.measureText(text).width <= room) return text;
  let end = text.length;
  while (end > 1 && ctx.measureText(`${text.slice(0, end)}…`).width > room) end -= 1;
  return `${text.slice(0, end)}…`;
}

/** Each sector's project on the rim, the larger sectors first; one that would lie on another is left out. */
function names(ctx, { x, y, radius, width, sectors }, sector, palette) {
  const room = Math.min(120, Math.max(64, radius * 0.6));
  /** @type {Array<{ x: number, y: number, half: number }>} */
  const taken = [];
  const bySize = [...sectors].sort((a, b) => b.to - b.from - (a.to - a.from));
  for (const { project, from, to } of bySize) {
    const text = sector(project);
    const angle = (from + to) / 2;
    const half = Math.min(room, ctx.measureText(text).width) / 2 + 4;
    const at = {
      x: Math.min(width - half, Math.max(half, x + Math.cos(angle) * radius)),
      ...{ y: y + Math.sin(angle) * radius, half },
    };
    const free = taken.every(
      (one) => Math.abs(one.y - at.y) >= 18 || Math.abs(one.x - at.x) >= one.half + half,
    );
    if (!free) continue;
    taken.push(at);
    word(ctx, text, at.x, at.y, room, { ...palette, muted: palette.text });
  }
}
