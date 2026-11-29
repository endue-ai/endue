// Where the name of each line goes: right beside its line, and over nothing else. Screen pixels.
import { distance, middle, sharedArea } from "./geometry.js";

const ALONG = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82, 0.1, 0.9];
const GAPS = [7, 14, 24, 38, 56, 80];
const SIDES = [
  [1, 0],
  [-1, 0],
  [0, -1],
  [0, 1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

const lengthsOf = (line) => line.slice(1).map((point, i) => distance(line[i], point));
const lengthOf = (line) => lengthsOf(line).reduce((sum, length) => sum + length, 0);

/** A point of a line, by the share of its length before it. */
export function along(line, share) {
  const lengths = lengthsOf(line);
  let left = lengthOf(line) * share;
  for (const [i, length] of lengths.entries()) {
    if (left <= length) return middle(line[i], line[i + 1], length ? left / length : 0);
    left -= length;
  }
  return line.at(-1);
}

/** Points of a line close enough together for none of it to pass a tag unseen. */
function sampled(line, step = 5) {
  return line.slice(1).flatMap((point, i) => {
    const n = Math.max(1, Math.ceil(distance(line[i], point) / step));
    return Array.from({ length: n }, (_, j) => middle(line[i], point, j / n));
  });
}

const corners = ({ left, top, right, bottom }) => [
  [left, top],
  [right, top],
  [right, bottom],
  [left, bottom],
];

/**
 * @param {{width: number, height: number, line: number[][]}[]} tags
 * @param {{cells: number[][][], boxes: object[], lines: number[][][], thin: number[][][],
 *   width: number, height: number}} scene
 *   `cells` and `boxes` hold icons and names, `thin` the membership lines.
 * @returns {{left: number, top: number, right: number, bottom: number}[]}
 */
export function placeTags(tags, scene) {
  const shapes = [...scene.cells, ...scene.boxes.map(corners)];
  const points = scene.lines.flatMap((line) => sampled(line));
  const thin = scene.thin.flatMap((line) => sampled(line));
  const placed = [];
  const boxes = new Map();
  // A short line has the fewest places beside it, so it chooses first.
  for (const tag of [...tags].sort((a, b) => lengthOf(a.line) - lengthOf(b.line))) {
    const { width, height, line } = tag;
    let best = { cost: Number.POSITIVE_INFINITY, box: undefined };
    for (const share of ALONG) {
      const [x, y] = along(line, share);
      for (const gap of GAPS)
        for (const [dx, dy] of SIDES) {
          const mx = x + dx * (width / 2 + gap);
          const my = y + dy * (height / 2 + gap);
          const box = {
            left: mx - width / 2,
            right: mx + width / 2,
            top: my - height / 2,
            bottom: my + height / 2,
          };
          let cost = (gap * gap) / 8 + Math.abs(share - 0.5) * 24;
          if (cost >= best.cost) continue;
          const near = { ...box, left: box.left - 3, right: box.right + 3 };
          const within = ([px, py]) =>
            px > near.left && px < near.right && py > box.top - 3 && py < box.bottom + 3;
          if (box.left < 0 || box.top < 0 || box.right > scene.width || box.bottom > scene.height)
            cost += 4000;
          for (const shape of shapes) cost += sharedArea(shape, near) * 5;
          for (const other of placed) cost += sharedArea(corners(other), near) * 8;
          cost += points.filter(within).length * 50 + thin.filter(within).length * 12;
          if (cost < best.cost) best = { cost, box };
        }
    }
    placed.push(best.box);
    boxes.set(tag, best.box);
  }
  return tags.map((tag) => boxes.get(tag));
}
