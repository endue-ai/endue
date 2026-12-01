// What the map shows: the parts of this Mac, the things outside it, and how they are related. A use
// is drawn only where a report shows one: an open connection, an open file, the chosen sound output
// or a reading. A device that is only attached gets a link. Pure: topology.js calls it.
import { clientsOf, connections, order, users } from "./clients.js";
import { measures, radios, usbDevices } from "./devices.js";
import { msg } from "./model.js";

/** How many cells each branch has room for. The last one stands for the rest when there are more. */
export const ROOM = { network: 3, apps: 5, usb: 3, hardware: 3, sensors: 3, bluetooth: 3 };

/** The kinds of path, in the order they are numbered. */
export const PATHS = ["internet", "nearby", "files", "audio", "measure"];

/**
 * @typedef {import("./model.js").Label} Label
 * @typedef {import("./model.js").MapNode} MapNode
 * @typedef {{id: string, node: string, kind: string, label: Label, short?: Label, sub?: Label,
 *   side?: string}} Cell
 *   `node` is the item of the hierarchy it stands for, `short` and `sub` are written on the cell,
 *   and `side` is the branch its uses lead to.
 * @typedef {{path: string, from: string, to: string, label: Label}} Use
 */

/** Uses between the same two cells are one line, whatever their number. */
function useList() {
  const found = new Map();
  return {
    add(path, from, to, kind, facts = {}) {
      const key = JSON.stringify([path, from, to]);
      const use = found.get(key) ?? { path, from, to, kind, facts: {} };
      for (const [name, count] of Object.entries(facts))
        use.facts[name] = (use.facts[name] ?? 0) + count;
      found.set(key, use);
    },
    /** The uses once the cells that share one have been joined. */
    joined(alias) {
      const merged = useList();
      for (const { path, from, to, kind, facts } of found.values())
        merged.add(path, alias.get(from) ?? from, alias.get(to) ?? to, kind, facts);
      return merged.all();
    },
    all: () =>
      [...found.values()].map(({ path, from, to, kind, facts }) => ({
        path,
        from,
        to,
        label: msg(`use.${useLabel(kind, facts)}`),
      })),
  };
}

function useLabel(kind, { https = 0, other = 0, read = 0, write = 0 }) {
  if (kind === "traffic") return https ? (other ? "httpsMixed" : "https") : "network";
  if (kind === "files") return read && write ? "readWrite" : write ? "write" : "read";
  return kind;
}

function appKind(label) {
  if (label === "Safari" || label === "Finder") return label.toLowerCase();
  return /^(terminal|iterm2?|ghostty|kitty|wezterm)$/i.test(String(label)) ? "terminal" : "app";
}

/** Keep what there is room for; one last cell stands for the rest, and their uses start from it. */
function fold(branch, cells, alias) {
  const room = ROOM[branch];
  if (cells.length <= room) return cells;
  const rest = cells.slice(room - 1);
  const id = `${branch}.more`;
  for (const cell of rest) alias.set(cell.id, id);
  const label = msg("map.more", { count: rest.length });
  return [...cells.slice(0, room - 1), { id, node: branch, kind: "more", label }];
}

/**
 * @param {MapNode} tree @param {{entries: object[], services: object[]}} facts
 * @returns {{mac: Cell, branches: {id: string, label: Label, cells: Cell[]}[],
 *   outside: (Cell & {branch: string})[], uses: Use[], links: {from: string, to: string}[],
 *   paths: {id: string, leaves: boolean, steps: Label[]}[]}}
 */
export function systemMap(tree, { entries, services }) {
  const branch = (id) => tree.children.find((n) => n.id === id);
  const board = { cells: {}, outside: [], uses: useList(), links: [], paths: [] };
  const clients = clientsOf(branch("apps"));
  connections(board, clients, branch("network"), entries, services);
  usbDevices(board, clients, branch("usb"));
  radios(board, branch("bluetooth"));
  measures(board, branch("hardware"), branch("sensors"));

  // The program a path names first has to be there for the path to be followed.
  const first = new Set(["far", "near", "files"].map((kind) => users(clients, kind)[0]));
  const shown = clients.filter((c) => c.app || c.files || c.far || c.near);
  shown.sort(
    (a, b) =>
      Number(first.has(b)) - Number(first.has(a)) ||
      order(a, b) ||
      b.far + b.near - (a.far + a.near),
  );
  board.cells.apps = shown.map(({ item, files, far, near }) => ({
    id: item.id,
    node: item.id,
    kind: appKind(item.label),
    label: item.label,
    side: files ? "usb" : far + near ? "network" : undefined,
  }));

  const alias = new Map();
  const branches = Object.keys(ROOM).map((id) => ({
    id,
    label: msg(`branch.${id}`),
    cells: fold(id, board.cells[id] ?? [], alias),
  }));
  const links = new Map();
  for (const { from, to } of board.links) {
    const link = { from: alias.get(from) ?? from, to };
    links.set(JSON.stringify(link), link);
  }
  const name = String(tree.label);
  const kind = /macbook/i.test(name) ? "laptop" : /imac/i.test(name) ? "display" : "box";
  const machine = typeof tree.label === "string" ? tree.label : undefined;
  return {
    mac: { id: "computer", node: "computer", kind, label: msg("map.mac"), sub: machine },
    branches,
    outside: board.outside,
    uses: board.uses.joined(alias),
    links: [...links.values()],
    paths: PATHS.flatMap((id) => board.paths.find((path) => path.id === id) ?? []).map((path) => ({
      ...path,
      steps: path.steps.filter(Boolean),
    })),
  };
}
