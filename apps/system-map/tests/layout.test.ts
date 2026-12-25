import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { frame, frameUnder, outsideBox, SCALE } from "../ui/frame.js";
import { camera, distance, enters, hexagon, meets, middle, sharedArea } from "../ui/geometry.js";
import { deck, layout } from "../ui/layout.js";
import { placeTags } from "../ui/tags.js";
import { snapshot } from "../ui/topology.js";
import { busy, desktop, notebook } from "./reports.js";

const cases = { notebook, desktop };

/** Points of a line, 4 units apart. */
const steps = (line: number[][]) =>
  line.slice(1).flatMap((to, i) => {
    const from = line[i] ?? to;
    const count = Math.max(1, Math.ceil(distance(from, to) / 4));
    return Array.from({ length: count }, (_, j) => middle(from, to, j / count));
  });
const places = ["router", "servers", "nearby", "drives", "usbDevices", "audio", "radios"];

/** The most the map can hold: every cell of every branch, and every thing outside. */
function full() {
  const { map } = snapshot(desktop);
  const branches = map.branches.map((branch) => ({
    ...branch,
    cells: Array.from({ length: branch.id === "apps" ? 5 : 3 }, (_, i) => {
      const id = `${branch.id}.${i}`;
      return { id, node: branch.id, kind: "app", label: id };
    }),
  }));
  const branchOf = (id: string) =>
    /drives|usb/.test(id) ? "usb" : /audio|radios/.test(id) ? "bluetooth" : "network";
  const outside = places.map((id) => {
    const kind = { servers: "servers", audio: "headphones", router: "router" }[id] ?? "device";
    return { id, node: id, kind, label: id, branch: branchOf(id) };
  });
  return { ...map, branches, outside, uses: [], links: [] };
}

it.each(Object.entries(cases))("keeps every line of the %s off all cells", (_, reports) => {
  const { nodes, lines, members } = layout(snapshot(reports).map);
  const flat = lines.map(({ deck: points }) => points.map(([x = 0, , z = 0]) => [x, z]));
  for (const cell of nodes.filter((node) => node.kind !== "outside")) {
    const shape = hexagon(cell.x, cell.z, cell.radius);
    for (const points of [...flat, ...members])
      for (const [i, point] of points.slice(1).entries())
        expect(enters(points[i], point, shape), `${points[0]} over ${cell.id}`).toBe(false);
  }
});

/** Every relation the map can have, with all its cells and everything outside there. */
function everyRelation() {
  const map = full();
  const ids = (id: string) =>
    (map.branches.find((branch) => branch.id === id)?.cells ?? []).map((cell) => cell.id);
  const pairs = (from: string[], to: string[]) => from.flatMap((a) => to.map((b) => [a, b]));
  return {
    ...map,
    uses: [
      ...pairs(ids("apps"), [...ids("network"), ...ids("usb").slice(0, 1)]),
      ...pairs(ids("network"), ["router", "servers", "nearby"]),
      ...pairs(ids("usb").slice(0, 1), ["drives", "usbDevices"]),
      ...pairs(ids("bluetooth"), ["audio", "radios"]),
      ...pairs(ids("sensors"), ids("hardware").slice(0, 1)),
    ].map(([from = "", to = ""]) => ({ path: "internet", from, to, label: "" })),
  };
}

it("finds every line there can be a way that touches no other cell", () => {
  const { uses } = everyRelation();
  for (const use of uses) {
    const { nodes, lines } = layout({ ...everyRelation(), uses: [use] });
    const points = lines[0]?.deck.map(([x = 0, , z = 0]) => [x, z]) ?? [];
    expect(points.length, `${use.from} to ${use.to}`).toBeGreaterThan(1);
    for (const cell of nodes.filter((node) => node.kind !== "outside")) {
      const shape = hexagon(cell.x, cell.z, cell.radius + 4);
      if (cell.id === use.from || cell.id === use.to) continue;
      for (const [i, point] of points.slice(1).entries())
        expect(enters(points[i], point, shape), `${use.from} to ${use.to}: ${cell.id}`).toBe(false);
    }
  }
});

it.each(Object.entries({ ...cases, busy }))(
  "keeps lines of the %s that lead to different places apart",
  (_, reports) => {
    const { nodes, lines } = layout(snapshot(reports).map);
    const at = new Map(nodes.map((node) => [node.id, [node.x, node.z]]));
    const drawn = lines
      .map(({ from, to, deck: line }) => ({
        from,
        to,
        points: line.map(([x = 0, , z = 0]) => [x, z]),
      }))
      .filter(({ points }) => points.length > 1);
    for (const [i, a] of drawn.entries())
      for (const b of drawn.slice(i + 1)) {
        if (a.to === b.to) continue;
        // Lines meet at a cell they share, and may cross. They never run on one another.
        const shared = [a.from, a.to].filter((id) => id === b.from || id === b.to);
        const free = steps(a.points).filter((point) =>
          shared.every((id) => distance(point, at.get(id)) > 100),
        );
        const close = free.filter((point) => steps(b.points).some((p) => distance(point, p) < 6));
        expect(close.length * 4, `${a.from} > ${a.to} on ${b.from} > ${b.to}`).toBeLessThan(40);
      }
  },
);

it.each(Object.entries({ ...cases, busy }))(
  "starts and points no line of the %s on a line that leads elsewhere",
  (_, reports) => {
    const { lines } = layout(snapshot(reports).map);
    const drawn = lines.filter(({ deck: points }) => points.length > 1);
    for (const a of drawn) {
      const [first, last] = [a.deck[0], a.deck.at(-1)].map((p) => [p?.[0] ?? 0, p?.[2] ?? 0]);
      // At a gate a line goes on.
      const ends = a.over.length ? [first] : [first, last];
      for (const b of drawn.filter((line) => line.to !== a.to)) {
        const points = steps(b.deck.map(([x = 0, , z = 0]) => [x, z]));
        for (const end of ends) {
          const apart = Math.min(...points.map((point) => distance(point, end ?? [])));
          expect(apart, `${a.from} > ${a.to} on ${b.from} > ${b.to}`).toBeGreaterThan(12);
        }
      }
    }
  },
);

it("keeps this Mac's cells apart on the deck and everything else off it", () => {
  const { nodes } = layout(full());
  expect(new Set(nodes.map(({ x, z }) => `${x},${z}`)).size).toBe(nodes.length);
  const inside = nodes.filter((node) => node.kind !== "outside");
  for (const [i, a] of inside.entries()) {
    const corners = hexagon(a.x, a.z, a.radius);
    for (const corner of corners) expect(meets([0, 0], corner, deck)).toEqual(corner);
    for (const b of inside.slice(i + 1)) {
      const apart = distance([a.x, a.z], [b.x, b.z]);
      expect(apart).toBeGreaterThan(((a.radius + b.radius) * Math.sqrt(3)) / 2);
    }
  }
  for (const thing of nodes.filter((node) => node.kind === "outside"))
    for (const corner of hexagon(thing.x, thing.z, thing.radius))
      expect(distance(meets([0, 0], corner, deck), corner)).toBeGreaterThan(0);
  expect(inside.find((n) => n.kind === "mac")).toMatchObject({ x: 0, z: 0, radius: 132 });
});

it("stands Finder by USB, Safari by the network and the rest between them", () => {
  const { nodes } = layout(snapshot(notebook).map);
  const near = (label: string, id: string) => {
    const cell = nodes.find((node) => node.label === label);
    const hub = nodes.find((node) => node.id === `hub.${id}`);
    if (!cell || !hub) throw Error(`${label} or ${id} is missing`);
    return distance([cell.x, cell.z], [hub.x, hub.z]);
  };
  expect(near("Finder", "usb")).toBeLessThan(near("Safari", "usb"));
  expect(near("Safari", "network")).toBeLessThan(near("Finder", "network"));
  expect(near("Finder", "usb")).toBeLessThan(near("Terminal", "usb"));
});

it("takes each line that leaves through one gate on the deck's edge", () => {
  const { lines, gates } = layout(snapshot(notebook).map);
  expect(gates.map((gate) => gate.id)).toEqual(["router", "drives", "audio"]);
  for (const { id, x, z } of gates) {
    const line = lines.find((it) => it.to === id);
    expect(line?.deck.at(-1)).toEqual([x, 0, z]);
    expect(line?.over[0]).toEqual([x, 0, z]);
  }
  // From the router to the servers nothing touches the deck.
  expect(lines.find((it) => it.to === "servers")?.deck).toEqual([]);
});

it("shows the largest map whole in the smallest window that opens with the map", () => {
  const page = readFileSync(join(import.meta.dirname, "../ui/page.js"), "utf8");
  const [, width, height] = /min-width: (\d+)px\) and \(min-height: (\d+)px/.exec(page) ?? [];
  const header = 115;
  const { nodes } = layout(full());
  const box = { width: Number(width), height: Number(height) - header };
  expect(frame(nodes, box)).toMatchObject(box);
  expect(frame(nodes, { width: 360, height: 400 })).toMatchObject({ scale: SCALE.least });
});

it("opens at a size where the paths stand clear of the map", () => {
  const manifest = JSON.parse(readFileSync(join(import.meta.dirname, "../app.json"), "utf8"));
  const { size } = manifest.surfaces[0].window;
  const { nodes } = layout(snapshot(notebook).map);
  // Under the window's title bar, the page's header and the paths to choose from.
  const room = { width: size.width, height: size.height - 36 - 115 };
  const panel = { width: 336, height: 296 };
  const view = frameUnder(nodes, room, panel);
  if (!view) throw Error("the panel has no room");
  expect(view).toMatchObject(room);
  const at = camera(view);
  const box = {
    left: room.width - panel.width,
    top: room.height - panel.height,
    right: room.width,
    bottom: room.height,
  };
  expect(
    sharedArea(
      deck.map(([x, z]) => at(x, 0, z)),
      box,
    ),
  ).toBe(0);
  for (const thing of nodes.filter((node) => node.kind === "outside")) {
    const [x, y] = at(thing.x, 0, thing.z);
    const own = outsideBox(thing, view.scale, view.tilt);
    expect(x + own.right > box.left && y + own.bottom > box.top, thing.id).toBe(false);
  }
  expect(frameUnder(nodes, { width: 800, height: 400 }, panel)).toBeUndefined();
});

it("puts a line's name nearer its own lines than any other", () => {
  const row = (y: number, end = 300) => [
    [0, y],
    [end, y],
  ];
  // Beside the first line there is room, but as near to one of these.
  const others = [row(66, 170), row(134, 170)];
  const place = (...lines: number[][][]) => {
    const scene = { cells: [], boxes: [], thin: [], width: 400, height: 320 };
    const [box] = placeTags([{ width: 60, height: 20, short: 20, lines }], {
      ...scene,
      lines: [...others, ...lines],
    });
    if (!box) throw Error("no place");
    return box;
  };
  // Past the ends of the others, or beside another line with the same name.
  expect(place(row(100)).left).toBeGreaterThan(170);
  expect(place(row(100, 170), row(250)).top).toBeGreaterThan(220);
});

it("covers the middle of a line before an end, where its start or its arrowhead is", () => {
  const row = (y: number, from: number, to: number) => [
    [from, y],
    [to, y],
  ];
  // Above its line another passes, and below it one ends between two more. There is no other room.
  const own = row(23, 10, 390);
  const tip = [200, 40];
  const others = [row(8, 0, 400), [[200, 60], tip], row(38, 0, 130), row(38, 270, 400)];
  const [box] = placeTags([{ width: 120, height: 16, short: 120, lines: [own] }], {
    cells: [],
    boxes: [],
    thin: [],
    lines: [own, ...others],
    width: 400,
    height: 46,
  });
  expect(box?.bottom).toBeLessThan(tip[1] ?? 0);
});

it("puts a line's name beside its line, over no cell, line or other name", () => {
  const cell = hexagon(200, 100, 40);
  const row = (y: number) => [
    [0, y],
    [140, y],
  ];
  const own = row(100);
  const tag = { width: 60, height: 20, short: 20, lines: [own] };
  const boxes = placeTags([tag, { ...tag }], {
    cells: [cell],
    boxes: [],
    lines: [own, row(80)],
    thin: [],
    width: 400,
    height: 300,
  });
  const shape = (box: (typeof boxes)[number]) => {
    const { left, top, right, bottom } = box;
    return [
      [left, top],
      [right, top],
      [right, bottom],
      [left, bottom],
    ];
  };
  for (const [i, box] of boxes.entries()) {
    for (const other of boxes.slice(i + 1)) expect(sharedArea(shape(box), other)).toBe(0);
    expect(sharedArea(cell, box)).toBe(0);
    expect(box.left).toBeGreaterThanOrEqual(0);
    for (const y of [100, 80]) expect(box.bottom < y || box.top > y).toBe(true);
    expect(box.top - 100).toBeLessThan(40);
  }
});
