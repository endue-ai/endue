// @vitest-environment jsdom
import { expect, it } from "vitest";
import { buildScene, paceOf, STEP, widthOf } from "../ui/scene.js";
import type { Row } from "../ui/view.js";
import { HEAD, linux } from "./fixtures";
import { $, computer, createDisk, mount } from "./harness";
import { inUse } from "./places-fixtures";

const placed = async (more = {}) => {
  const disk = createDisk();
  const window = await mount({ disk, store: { places: inUse(disk) }, ...more });
  await window.settle();
  return window;
};
const sceneOf = (window: Awaited<ReturnType<typeof mount>>) => window.stage.globe.scene();

/** A destination as the view gives it, moving these bytes a second each way. */
function row(id: string, rateIn: number, rateOut: number): Row {
  return {
    ...{
      id,
      owner: { kind: "app", name: "Engine" },
      ownerKey: "app Engine ",
      colour: 0,
      address: id,
    },
    ...{ where: null, point: { lon: 10, lat: 20, exact: true }, rateIn, rateOut },
    ...{
      totalIn: 0,
      totalOut: 0,
      firstSeen: 0,
      connections: 1,
      open: 1,
      ports: [443],
      processes: [],
    },
    ...{ lastByte: 0, seenKey: id, isNew: false },
  };
}
const scene = (rows: Row[], reduced = false) =>
  buildScene({
    ...{ rows, home: null, view: { lat: 20 }, now: 0, reduced, live: true },
    ...{ chosen: null, lit: null, rings: [], letters: () => "En" },
  });

it("an empty journal and no live connection give no arc and no pulse", async () => {
  const window = await mount({ computer: computer(linux, { connections: "" }) });
  await window.pass(4_000);
  expect(sceneOf(window).arcs).toHaveLength(0);
  expect(sceneOf(window).marks).toHaveLength(0);
  expect(sceneOf(window).pulses).toBe(0);
  window.close();
});

it("every arc is a destination of the model and every destination an arc", async () => {
  const window = await placed();
  const ids = window.stage.rows().map(({ id }) => id);
  expect(ids).toHaveLength(4);
  const arcs = sceneOf(window).arcs.map(({ id }) => id);
  expect(new Set(arcs).size).toBe(arcs.length);
  expect([...arcs].sort()).toEqual([...ids].sort());
  expect(sceneOf(window).marks).toEqual([]);
  window.close();

  // Without a database each is Unplaced: one mark each on the ring.
  const unplaced = await mount();
  const rows = unplaced.stage.rows().map(({ id }) => id);
  expect(rows).toHaveLength(4);
  expect(sceneOf(unplaced).arcs).toEqual([]);
  expect(
    sceneOf(unplaced)
      .marks.map(({ id }) => id)
      .sort(),
  ).toEqual([...rows].sort());
  unplaced.close();
});

it("an arc's width follows its rate on a logarithmic scale and its pulses travel the way more bytes go", () => {
  const widths = [1_000, 10_000, 100_000, 1_000_000].map(widthOf);
  for (let at = 1; at < widths.length; at++)
    expect((widths[at] ?? 0) - (widths[at - 1] ?? 0)).toBeCloseTo(STEP);
  const paces = [1_000, 10_000, 100_000].map(paceOf);
  expect(paces[1]).toBeGreaterThan(paces[0] ?? 0);
  expect(paces[2]).toBeGreaterThan(paces[1] ?? 0);

  const [out, back] = scene([row("a", 100, 5_000), row("b", 5_000, 100)]).arcs;
  expect(out?.direction).toBe(1);
  expect(back?.direction).toBe(-1);
  expect(out?.pulses).toBeGreaterThan(0);
  // Under reduced motion there are none.
  expect(scene([row("a", 100, 5_000)], true).pulses).toBe(0);
});

it("an arc fades over 30 seconds after its last byte", async () => {
  const window = await placed();
  expect(sceneOf(window).arcs).toHaveLength(4);
  // Every connection closes: their last bytes were in the first look.
  window.computer.connections = `${HEAD}\n`;
  await window.pass(28_000, 1_000);
  const fading = sceneOf(window).arcs;
  expect(fading).toHaveLength(4);
  expect(Math.max(...fading.map(({ alpha }) => alpha))).toBeLessThan(0.3);
  await window.pass(1_000, 1_000);
  expect(sceneOf(window).arcs).toHaveLength(4);
  await window.pass(1_000, 1_000);
  expect(sceneOf(window).arcs).toHaveLength(0);
  expect(window.stage.rows()).toHaveLength(0);
  window.close();
});

it("arcs start at home, or at the near pole with a sentence until home is picked", async () => {
  const away = await placed();
  const pole = sceneOf(away);
  expect(pole.home).toEqual({ lon: 0, lat: 90, picked: false });
  for (const arc of pole.arcs) expect(arc.from).toEqual([0, 90]);
  expect($("#home").hidden).toBe(false);
  expect($("#home-ask").textContent).toBe(
    "Arcs start at a pole until you say where you are. Pick the place on the globe, or type a city.",
  );
  away.close();

  const home = { lat: 37.57, lon: 127, label: "Seoul, South Korea" };
  const here = await placed({ settings: { home } });
  for (const arc of sceneOf(here).arcs) expect(arc.from).toEqual([127, 37.57]);
  expect(sceneOf(here).home.picked).toBe(true);
  expect($("#home").hidden).toBe(true);
  expect($("#home-said p").textContent).toBe("Arcs start at Seoul, South Korea.");
  here.close();
});
