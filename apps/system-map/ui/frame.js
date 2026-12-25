// What the window shows of the map. The drawing is scaled to the box, and type is not: below the
// smallest scale a name no longer fits its cell, so the map keeps that scale and scrolls.
import { camera, hull, RISE, sharedArea } from "./geometry.js";
import { DECK, deck, SIZE } from "./layout.js";

export const SCALE = { least: 0.56, most: 1.15 };
const TILTS = [0.74, 0.7, 0.66, 0.62];
const MARGIN = 12;
/** Where the map stands in a box with room to spare: its middle, then away from the panel. */
const ALIGNS = [
  [0.5, 0.5],
  [0.5, 0],
  [0, 0],
];

/** The room a name takes beside a thing outside, and the line under the deck. */
export const NAME = { width: 148, height: 38, gap: 6 };
const CAPTION = 30;

/** How high each thing outside stands, in floor units. */
const TALL = { router: 92, servers: 88, headphones: 106, nearby: 64, drive: 20, device: 40 };
/** The servers' name stands over them: the line from the router arrives from below. */
export const nameAbove = (node) => node.icon === "servers";

/** The boxes of a thing outside, its drawing and its name, around the point it stands on. */
export function outsideParts(node, scale, tilt) {
  const { radius } = SIZE.outside;
  const half = radius * scale;
  const stands = (radius * tilt * 0.6 + (TALL[node.icon] ?? 24) * RISE) * scale;
  const top = -Math.max(stands, radius * tilt * scale);
  const bottom = (radius * tilt + 20 * RISE) * scale;
  const name = { left: -NAME.width / 2, right: NAME.width / 2 };
  if (nameAbove(node)) Object.assign(name, { top: top - NAME.gap - NAME.height, bottom: top });
  else Object.assign(name, { top: bottom, bottom: bottom + NAME.gap + NAME.height });
  return [{ left: -half, right: half, top, bottom }, name];
}

/** The box around both. */
export function outsideBox(node, scale, tilt) {
  const [drawing, name] = outsideParts(node, scale, tilt);
  return {
    left: Math.min(drawing.left, name.left),
    right: Math.max(drawing.right, name.right),
    top: Math.min(drawing.top, name.top),
    bottom: Math.max(drawing.bottom, name.bottom),
  };
}

function extent(nodes, scale, tilt) {
  const at = camera({ x: 0, y: 0, scale, tilt });
  const box = {
    left: -DECK.radius * scale,
    right: DECK.radius * scale,
    top: at(0, 0, deck[1][1])[1],
    bottom: at(0, -DECK.height, deck[4][1])[1] + CAPTION,
  };
  for (const node of nodes) {
    if (node.kind !== "outside") continue;
    const [x, y] = at(node.x, 0, node.z);
    const own = outsideBox(node, scale, tilt);
    box.left = Math.min(box.left, x + own.left);
    box.right = Math.max(box.right, x + own.right);
    box.top = Math.min(box.top, y + own.top);
    box.bottom = Math.max(box.bottom, y + own.bottom);
  }
  return box;
}

const size = (box) => [box.right - box.left + 2 * MARGIN, box.bottom - box.top + 2 * MARGIN];

function largest(nodes, room, tilt) {
  let [low, high] = [SCALE.least, SCALE.most];
  const fits = (scale) => size(extent(nodes, scale, tilt)).every((v, i) => v <= room[i]);
  if (!fits(low)) return low;
  for (let i = 0; i < 9; i++) {
    const half = (low + high) / 2;
    if (fits(half)) low = half;
    else high = half;
  }
  return low;
}

const fitting = (nodes, { width, height }) =>
  TILTS.map((tilt) => ({ tilt, scale: largest(nodes, [width, height], tilt) }));

const overlaps = (a, b) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Whether a panel in the bottom right corner leaves the map clear. */
function leavesClear(nodes, view, panel) {
  const at = camera(view);
  const box = {
    left: view.width - panel.width - MARGIN,
    top: view.height - panel.height - MARGIN,
    right: view.width,
    bottom: view.height,
  };
  const edge = deck.flatMap(([x, z]) => [at(x, 0, z), at(x, -DECK.height, z)]);
  if (sharedArea(hull(edge), box) > 0) return false;
  return nodes.every((node) => {
    if (node.kind !== "outside") return true;
    const [x, y] = at(node.x, 0, node.z);
    const own = outsideBox(node, view.scale, view.tilt);
    const placed = { left: x + own.left, right: x + own.right };
    return !overlaps({ ...placed, top: y + own.top, bottom: y + own.bottom }, box);
  });
}

function stand(nodes, box, scale, tilt, [ax, ay]) {
  const seen = extent(nodes, scale, tilt);
  const [wide, tall] = size(seen);
  const width = Math.max(box.width, wide);
  const height = Math.max(box.height, tall);
  const x = (width - wide) * ax + MARGIN - seen.left;
  const y = (height - tall) * ay + MARGIN - seen.top;
  return { width, height, scale, tilt, x, y };
}

/**
 * The camera that shows the whole map in a box, at the largest scale it has room for. Where even
 * the smallest has too little height, the camera is as low as it goes.
 * @param {import("./layout.js").Placed[]} nodes @param {{width: number, height: number}} box
 */
export function frame(nodes, box) {
  const views = fitting(nodes, box);
  const best = Math.max(...views.map((view) => view.scale));
  const largest = views
    .filter((view) => view.scale > best - 0.01)
    .map(({ scale, tilt }) => stand(nodes, box, scale, tilt, ALIGNS[0]));
  return largest.find((view) => view.height <= box.height) ?? largest.at(-1);
}

/**
 * The same with a panel over the bottom right corner, at most a little smaller; nothing when the
 * panel would cover the deck, a thing outside or a name.
 * @param {{width: number, height: number}} panel
 */
export function frameUnder(nodes, box, panel) {
  const views = fitting(nodes, box);
  const best = Math.max(...views.map((view) => view.scale));
  for (const share of [1, 0.96, 0.92, 0.88]) {
    const scale = best * share;
    if (scale < SCALE.least) return;
    for (const { tilt } of views.filter((view) => view.scale >= scale - 0.01))
      for (const align of ALIGNS) {
        const view = stand(nodes, box, scale, tilt, align);
        const fits = view.width <= box.width && view.height <= box.height;
        if (fits && leavesClear(nodes, view, panel)) return view;
      }
  }
}
