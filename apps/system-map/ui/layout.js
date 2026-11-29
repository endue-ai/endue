// Where everything on the map stands, in floor units: the cells on the lattice, the things outside
// around the deck, and the lines between them. Lines on the deck run in the channels between cells,
// so none covers an icon or a name. Pure, and the same for the same map whatever the window's size.
import {
  bend,
  D,
  distance,
  enters,
  hexagon,
  hexEdge,
  hull,
  meets,
  middle,
  RISE,
  slot,
} from "./geometry.js";

/**
 * @typedef {import("./geometry.js").Point} Point
 * @typedef {import("./relations.js").Cell & {icon: string, x: number, z: number, radius: number,
 *   height: number, parent?: string, branch?: string}} Placed
 *   `kind` is one of the sizes, and `icon` is what stands on it.
 */

export const SIZE = {
  mac: { radius: 132, height: 20 },
  hub: { radius: 68, height: 10 },
  cell: { radius: 66, height: 7 },
  outside: { radius: 86, height: 0 },
};
/** The deck is this Mac: its edge is where the Mac ends. */
export const DECK = { radius: 600, height: 22 };
export const deck = hexagon(0, 0, DECK.radius, true);

const HUBS = {
  network: [2, 0],
  apps: [0, 2],
  usb: [-2, 2],
  hardware: [-2, 0],
  sensors: [0, -2],
  bluetooth: [2, -2],
};
// The cells beside each hub. The ones left out, (2,1), (-2,3) and (-1,-2), are where the uses
// between branches cross. The apps lie between the network and USB, and have the most room.
const pairs = (text) => text.split(" ").map((pair) => pair.split(",").map(Number));
const SLOTS = {
  network: pairs("3,0 3,-1 2,-1"),
  usb: pairs("-3,3 -3,2 -2,1"),
  hardware: pairs("-2,-1 -3,0 -3,1"),
  sensors: pairs("0,-3 1,-3 -1,-1"),
  bluetooth: pairs("3,-3 2,-3 3,-2"),
  apps: pairs("1,2 1,1 0,3 -1,3 -1,2"),
};
// An app stands on the side its uses lead to, and one without a use in the middle.
const APPS = { network: [0, 1, 2, 3, 4], usb: [3, 4, 2, 1, 0], none: [2, 1, 0, 4, 3] };

// Each place outside, nearest the branch that leads to it. The second is for when the first is taken.
const PLACES = {
  router: pairs("770,70"),
  servers: pairs("905,400"),
  nearby: pairs("490,-492"),
  drives: pairs("-590,-452"),
  usbDevices: pairs("-590,-452 -790,-120"),
  audio: pairs("530,516"),
  radios: pairs("530,516 735,640"),
};

// Corners of the lattice, where three channels meet.
const CORNERS = (() => {
  const found = new Map();
  for (let q = -3; q <= 3; q++)
    for (let r = -3; r <= 3; r++) {
      if (Math.abs(q + r) > 3) continue;
      for (const point of hexagon(...slot(q, r), D / Math.sqrt(3)))
        found.set(point.map((v) => Math.round(v)).join(), point);
    }
  return [...found.values()];
})();

const angleTo = (from, to) => Math.atan2(to.z - from.z, to.x - from.x);

/** Every empty cell of the lattice too: the pattern the deck carries. */
export const LATTICE = Array.from({ length: 49 }, (_, i) => [Math.floor(i / 7) - 3, (i % 7) - 3])
  .filter(([q, r]) => Math.abs(q + r) <= 3)
  .map(([q, r]) => slot(q, r));

function place(map) {
  const nodes = new Map();
  const add = (item, kind, [x, z], more = {}) =>
    nodes.set(item.id, { ...item, ...more, icon: item.kind, kind, x, z, ...SIZE[kind] });
  add(map.mac, "mac", [0, 0]);
  for (const branch of map.branches) {
    const hub = `hub.${branch.id}`;
    add(
      { id: hub, node: branch.id, kind: branch.id, label: branch.label },
      "hub",
      slot(...HUBS[branch.id]),
      {
        parent: map.mac.id,
      },
    );
    const free = new Set(SLOTS[branch.id].keys());
    const take = (wanted) => {
      const at = wanted.find((i) => free.has(i));
      free.delete(at);
      return slot(...SLOTS[branch.id][at]);
    };
    const any = [...free];
    // The cell that stands for the rest takes the middle of the apps.
    const cells = [...branch.cells].sort((a, b) => (b.kind === "more") - (a.kind === "more"));
    for (const cell of branch.id === "apps" ? cells : branch.cells) {
      const last = cell.kind === "more" && branch.id === "apps";
      const wanted = last ? [2] : branch.id === "apps" ? APPS[cell.side ?? "none"] : any;
      add(cell, "cell", take([...wanted, ...any]), { parent: hub });
    }
  }
  const taken = [];
  for (const thing of map.outside) {
    const spot = PLACES[thing.id].find((p) => !taken.includes(p.join())) ?? PLACES[thing.id][0];
    taken.push(spot.join());
    add(thing, "outside", spot, { branch: `hub.${thing.branch}` });
  }
  return nodes;
}

/** What a line on the deck must go around: each cell with its side, the Mac with what it holds. */
function obstacles(nodes) {
  return [...nodes.values()]
    .filter((n) => n.kind !== "outside")
    .map((n) => {
      const base = hexagon(n.x, n.z, n.radius + 2);
      const up = n.kind === "mac" ? 150 : hidden(n.height);
      return { id: n.id, polygon: hull([...base, ...base.map(([x, z]) => [x, z + up])]) };
    });
}

/** The shortest way across the deck that enters no cell, with few bends and few crossings. */
function wayAcross(from, to, around, members) {
  const blocks = around.filter((o) => o.id !== from.id && o.id !== to.id);
  const clear = (a, b) => !blocks.some((o) => enters(a, b, o.polygon));
  const [start, end] = [
    [from.x, from.z],
    [to.x, to.z],
  ];
  if (clear(start, end)) return [start, end];
  const own = around.filter((o) => o.id === from.id || o.id === to.id);
  const points = [start, ...CORNERS, end];
  const cost = points.map(() => Number.POSITIVE_INFINITY);
  const before = points.map(() => -1);
  const left = new Set(points.keys());
  cost[0] = 0;
  while (left.size) {
    let at = -1;
    for (const i of left) if (at < 0 || cost[i] < cost[at]) at = i;
    left.delete(at);
    if (at === points.length - 1 || cost[at] === Number.POSITIVE_INFINITY) break;
    for (const i of left) {
      const next = cost[at] + distance(points[at], points[i]) + 40;
      if (next >= cost[i] || !clear(points[at], points[i])) continue;
      const ends = at === 0 || i === points.length - 1;
      if (!ends && own.some((o) => enters(points[at], points[i], o.polygon))) continue;
      const crossed = members.filter((m) => crosses(points[at], points[i], m)).length;
      if (next + crossed * 90 >= cost[i]) continue;
      cost[i] = next + crossed * 90;
      before[i] = at;
    }
  }
  const way = [];
  for (let i = points.length - 1; i >= 0; i = before[i]) way.unshift(points[i]);
  return way;
}

function crosses(a, b, [c, d]) {
  const side = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

/** How far back on the floor the side of a block hides it. */
const hidden = (height) => (height * RISE) / 0.62;

/** Move an end of a line from a cell's middle to outside its edge, clear of its block. */
function leave(way, node, gap, last = false) {
  const line = last ? [...way].reverse() : [...way];
  const angle = Math.atan2(line[1][1] - line[0][1], line[1][0] - line[0][0]);
  const behind = Math.max(0, Math.sin(angle)) * hidden(node.height);
  const out = hexEdge(node.radius, angle) + gap + behind;
  line[0] = [node.x + out * Math.cos(angle), node.z + out * Math.sin(angle)];
  return last ? line.reverse() : line;
}

/** Over the gap beyond the deck: points on the floor with a height. */
function arc(a, b) {
  const height = Math.max(34, Math.min(70, distance(a, b) * 0.2));
  return Array.from({ length: 25 }, (_, i) => {
    const t = i / 24;
    const [x, z] = middle(a, b, t);
    return [x, height * 4 * t * (1 - t), z];
  });
}

/**
 * Where an arc meets a thing outside: just inside the edge it stands on. What stands there hides
 * its back edge, so an arc from behind comes to its side.
 */
function reach([x, z], thing) {
  const angle = angleTo(thing, { x, z });
  if (Math.sin(angle) > 0.4)
    return [thing.x + (Math.sign(x - thing.x) || 1) * (hexEdge(thing.radius, 0) + 6), thing.z];
  const edge = hexEdge(thing.radius, angle) - 4;
  return [thing.x + edge * Math.cos(angle), thing.z + edge * Math.sin(angle)];
}

const floor = (points) => points.map(([x, z]) => [x, 0, z]);

/**
 * @param {ReturnType<typeof import("./relations.js").systemMap>} map
 * @returns {{nodes: Placed[], members: Point[][], gates: {id: string, x: number, z: number}[],
 *   lines: {use?: import("./relations.js").Use, link?: {from: string, to: string},
 *   deck: number[][], over: number[][]}[]}}
 *   `deck` is the part of a line on the deck and `over` the part outside it, as [x, y, z].
 */
export function layout(map) {
  const nodes = place(map);
  const around = obstacles(nodes);
  const members = [...nodes.values()]
    .filter((n) => n.parent)
    .map((n) => {
      const parent = nodes.get(n.parent);
      const way = [
        [parent.x, parent.z],
        [n.x, n.z],
      ];
      return leave(leave(way, parent, 3), n, 3, true);
    });

  // A thing outside is reached through one point of the deck's edge, on the way from its branch.
  const gates = new Map();
  for (const thing of nodes.values()) {
    if (thing.kind !== "outside") continue;
    const hub = nodes.get(thing.branch);
    const [x, z] = meets([hub.x, hub.z], [thing.x, thing.z], deck);
    const angle = angleTo({ x, z }, hub);
    const gate = { id: thing.id, x: x + 14 * Math.cos(angle), z: z + 14 * Math.sin(angle) };
    gates.set(thing.id, gate);
  }

  const used = new Set();
  function line(from, to, arrow) {
    if (from.kind === "outside") {
      // Beside the first thing, not over what stands on it.
      const side = Math.sign(to.x - from.x) || 1;
      const start = [from.x + side * (hexEdge(from.radius, 0) + 8), from.z];
      return { deck: [], over: arc(start, reach(start, to)) };
    }
    if (to.kind !== "outside") {
      const way = wayAcross(from, to, around, members);
      const ends = leave(leave(way, from, 12), to, arrow ? 6 : 12, true);
      return { deck: floor(bend(ends, 26)), over: [] };
    }
    const gate = gates.get(to.id);
    used.add(gate);
    const way = leave(wayAcross(from, gate, around, members), from, 12);
    const start = [gate.x, gate.z];
    return { deck: floor(bend(way, 26)), over: arc(start, reach(start, to)) };
  }

  const known = ({ from, to }) => nodes.has(from) && nodes.has(to);
  const lines = [
    ...map.links.filter(known).map((link) => ({ link })),
    ...map.uses.filter(known).map((use) => ({ use })),
  ].map((it) => {
    const { from, to } = it.use ?? it.link;
    return { ...it, ...line(nodes.get(from), nodes.get(to), Boolean(it.use)) };
  });
  return { nodes: [...nodes.values()], members, gates: [...used], lines };
}
