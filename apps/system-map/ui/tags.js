// Where the name of each line goes: right beside its line, nearer to it than to any other, and over
// nothing else. Screen pixels.
import { bounded, distance, middle, overlap, sharedArea } from "./geometry.js";

const ALONG = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82, 0.1, 0.9];
const GAPS = [7, 14, 24, 38, 56, 80];
const SIDES = [
  [1, 0],
  [-1, 0],
  ...[0, 0.5, -0.5, 1, -1].flatMap((dx) => [
    [dx, -1],
    [dx, 1],
  ]),
];

/** How much nearer its own line a name is, for nobody to take it for another's. */
const NEARER = 8;
/** What it costs to cover an end of a line. Its ends show where a line leads. */
const END = 900;
/**
 * A name that costs more than this hides other lines or could be theirs. There its words are left
 * out, if that helps. The list of the paths says what the number stands for.
 */
const CROWDED = 800;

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

const holds = ({ left, top, right, bottom }, [x, y]) =>
  x > left && x < right && y > top && y < bottom;

/** How far a box is from the nearest of the points. */
function away({ left, top, right, bottom }, points) {
  let least = Number.POSITIVE_INFINITY;
  for (const [x, y] of points) {
    const [dx, dy] = [Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom)];
    least = Math.min(least, dx * dx + dy * dy);
  }
  return Math.sqrt(least);
}

/**
 * @param {{width: number, height: number, short: number, lines: number[][][]}[]} tags
 *   A tag names all its lines, and stands beside the one with the most room. `short` is its width
 *   without the words, with the number of its path alone.
 * @param {{cells: number[][][], boxes: object[], lines: number[][][], thin: number[][][],
 *   width: number, height: number}} scene
 *   `cells` and `boxes` hold icons and names, `thin` the membership lines, and `lines` the others,
 *   those of the tags among them.
 * @returns {{left: number, top: number, right: number, bottom: number, short: boolean}[]}
 */
export function placeTags(tags, scene) {
  const shapes = [...scene.cells, ...scene.boxes.map(corners)].map((shape) => bounded(shape));
  const lines = new Map(scene.lines.map((line) => [line, sampled(line)]));
  const thick = [...lines.values()].map((line) => bounded(line));
  const ends = scene.lines.flatMap((line) => [line[0], line.at(-1)]);
  const thin = scene.thin.map((line) => bounded(sampled(line)));
  const placed = [];

  /** What it costs to stand at a place that costs something already, if it is less than `most`. */
  function costOf(box, start, most, own, others) {
    const near = { ...box, left: box.left - 3, right: box.right + 3 };
    const around = { ...near, top: box.top - 3, bottom: box.bottom + 3 };
    const covered = (all) =>
      all
        .filter((it) => overlap(it, around))
        .reduce((sum, it) => sum + it.points.filter((at) => holds(around, at)).length, 0);
    let cost = start;
    if (box.left < 0 || box.top < 0 || box.right > scene.width || box.bottom > scene.height)
      cost += 4000;
    cost += ends.filter((point) => away(near, [point]) < 5).length * END;
    cost += covered(thick) * 50 + covered(thin) * 12;
    if (cost >= most) return cost;
    for (const shape of shapes)
      if (overlap(shape, near)) cost += sharedArea(shape.points, near) * 5;
    for (const other of placed) cost += sharedArea(corners(other), near) * 8;
    if (cost >= most) return cost;
    return cost + Math.max(0, away(box, own) + NEARER - away(box, others)) * 40;
  }

  function find(tag, width) {
    const own = tag.lines.flatMap((line) => lines.get(line) ?? sampled(line));
    const others = [...lines].flatMap(([line, at]) => (tag.lines.includes(line) ? [] : at));
    const spots = tag.lines.flatMap((line) =>
      ALONG.map((share) => [...along(line, share), Math.abs(share - 0.5) * 24]),
    );
    let best = { cost: Number.POSITIVE_INFINITY, box: undefined };
    // From the nearest places on. One that costs more than the best for its distance alone ends it.
    for (const gap of GAPS) {
      const least = (gap * gap) / 2;
      if (least >= best.cost) break;
      for (const [x, y, off] of spots)
        for (const [dx, dy] of SIDES) {
          if (least + off >= best.cost) continue;
          const left = x + dx * (width / 2 + gap) - width / 2;
          const top = y + dy * (tag.height / 2 + gap) - tag.height / 2;
          const box = { left, top, right: left + width, bottom: top + tag.height };
          const cost = costOf(box, least + off, best.cost, own, others);
          if (cost < best.cost) best = { cost, box };
        }
    }
    return best;
  }

  const boxes = new Map();
  // A short line has the fewest places beside it, so it chooses first.
  const room = (tag) => tag.lines.reduce((sum, line) => sum + lengthOf(line), 0);
  for (const tag of [...tags].sort((a, b) => room(a) - room(b))) {
    const whole = find(tag, tag.width);
    const number = whole.cost > CROWDED ? find(tag, tag.short) : whole;
    const short = number.cost < whole.cost;
    const { box } = short ? number : whole;
    placed.push(box);
    boxes.set(tag, { ...box, short });
  }
  return tags.map((tag) => boxes.get(tag));
}
