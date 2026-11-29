import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { frame, frameUnder, outsideBox, SCALE } from "../ui/frame.js";
import { camera, distance, enters, hexagon, meets, sharedArea } from "../ui/geometry.js";
import { deck, layout } from "../ui/layout.js";
import { placeTags } from "../ui/tags.js";
import { snapshot } from "../ui/topology.js";
import { desktop, notebook } from "./reports.js";

const cases = { notebook, desktop };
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
    const line = lines.find(({ use }) => use?.to === id);
    expect(line?.deck.at(-1)).toEqual([x, 0, z]);
    expect(line?.over[0]).toEqual([x, 0, z]);
  }
  // From the router to the servers nothing touches the deck.
  expect(lines.find(({ use }) => use?.to === "servers")?.deck).toEqual([]);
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

it("puts a line's name beside its line, over no cell, line or other name", () => {
  const cell = hexagon(200, 100, 40);
  const row = (y: number) => [
    [0, y],
    [140, y],
  ];
  const tag = { width: 60, height: 20, line: row(100) };
  const boxes = placeTags([tag, { ...tag }], {
    cells: [cell],
    boxes: [],
    lines: [row(100), row(80)],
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
