// Where everything on the map stands, in floor units: the cells on the lattice, the things outside
// around the deck, and the lines between them (routes.js finds their ways). Pure, and the same for
// the same map whatever the window's size.
import { bend, distance, hexagon, hexEdge, meets, middle, slot } from "./geometry.js";
import { findWays, hidden } from "./routes.js";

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

const angleTo = (from, to) => Math.atan2(to.z - from.z, to.x - from.x);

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

/** One line for each pair of ends, with all its uses. A link between the same ends adds nothing. */
function relations(map, nodes) {
  const found = new Map();
  const add = ({ from, to }, uses) => {
    if (!nodes.has(from) || !nodes.has(to)) return;
    const key = JSON.stringify([from, to]);
    if (!found.has(key)) found.set(key, { from, to, uses: [] });
    found.get(key).uses.push(...uses);
  };
  for (const link of map.links) add(link, []);
  for (const use of map.uses) add(use, [use]);
  return [...found.values()];
}

/**
 * @param {ReturnType<typeof import("./relations.js").systemMap>} map
 * @returns {{nodes: Placed[], members: Point[][], gates: {id: string, x: number, z: number}[],
 *   lines: {from: string, to: string, uses: import("./relations.js").Use[],
 *   deck: number[][], over: number[][]}[]}}
 *   A line without a use is a link. `deck` is the part of a line on the deck and `over` the part
 *   outside it, as [x, y, z].
 */
export function layout(map) {
  const nodes = place(map);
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
  function wanted({ from, to, uses }) {
    const [start, end, gate] = [nodes.get(from), nodes.get(to), gates.get(to)];
    if (start.kind === "outside") return undefined;
    if (gate) used.add(gate);
    const draw = (way) => {
      const line = leave(way, start, 12);
      return gate ? line : leave(line, end, uses.length ? 6 : 12, true);
    };
    return { from: start, to: gate ?? end, target: to, leaves: Boolean(gate), draw };
  }
  const all = relations(map, nodes).map((it) => ({ it, want: wanted(it) }));
  // The lines that leave have the fewest ways to go, then the shortest, so they choose first.
  const far = ({ from, to, leaves }) =>
    (leaves ? 0 : 1e4) + distance([from.x, from.z], [to.x, to.z]);
  const order = all.flatMap(({ want }) => want ?? []).sort((a, b) => far(a) - far(b));
  const ways = findWays([...nodes.values()], members, order);

  const lines = all.map(({ it, want }) => {
    const [start, end] = [nodes.get(it.from), nodes.get(it.to)];
    if (!want) {
      // Beside the first thing, not over what stands on it.
      const side = Math.sign(end.x - start.x) || 1;
      const from = [start.x + side * (hexEdge(start.radius, 0) + 8), start.z];
      return { ...it, deck: [], over: arc(from, reach(from, end)) };
    }
    const way = ways.get(want);
    const over = want.leaves ? arc(way.at(-1), reach(way.at(-1), end)) : [];
    return { ...it, deck: floor(bend(way, 26)), over };
  });
  const open = [...gates.values()].filter((gate) => used.has(gate));
  return { nodes: [...nodes.values()], members, gates: open, lines };
}
