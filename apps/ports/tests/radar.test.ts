// @vitest-environment jsdom
import { expect, it } from "vitest";
import { linux } from "../../owners/tests/fixtures";
import { layout } from "../ui/radar.js";
import { $$, computer, crowd, listed, mount, START, view } from "./harness";

it("draws one mark per row, so the radar and the list never differ in count", async () => {
  for (const machine of [computer(), computer(linux), crowd(40)]) {
    for (const filters of [{}, { left: true }, { network: true }, { text: "node" }]) {
      const window = await mount({ computer: machine });
      await window.invoke("endue.ports.open", filters);
      window.paint.calls.length = 0;
      view("list");
      const rows = listed().sort();
      view("radar");
      const marks = window.radar.scene().marks.map(({ id }) => id);
      expect(marks.sort()).toEqual(window.app.state.shown.map(({ id }) => id).sort());
      if (marks.length < 12) expect(rows).toEqual(marks);
      // Each mark is drawn in its own place once each time the canvas is.
      expect(window.paint.count("save")).toBe(marks.length * window.paint.paints());
      window.close();
    }
  }

  // Where a mark stands: its sector is its project's, its distance its age, its size its memory.
  const window = await mount();
  const { sectors, marks, rings } = layout(window.app.state.rows, {
    ...{ width: 600, height: 600, now: START },
  });
  expect(sectors.map(({ project }) => project)).toEqual(["app", null]);
  expect(rings.map(({ age }) => age)).toEqual(["hour", "day", "week"]);
  const mark = (port: number) => marks.find(({ row }) => row.port === port);
  const at = (port: number) => mark(port)?.distance ?? 0;
  expect(at(5173)).toBeLessThan(rings[0]?.distance ?? 0);
  expect(at(5173)).toBeLessThan(at(5174));
  expect(at(6379)).toBeGreaterThan(rings[0]?.distance ?? 0);
  expect(at(3000)).toBeGreaterThan(at(6379));
  expect(at(3000)).toBeLessThan(rings[1]?.distance ?? 0);
  expect(mark(8080)?.size).toBeGreaterThan(mark(9000)?.size ?? 99);
  const app = sectors[0];
  for (const port of [3000, 5173, 5174]) {
    expect(mark(port)?.angle).toBeGreaterThan(app?.from ?? 0);
    expect(mark(port)?.angle).toBeLessThan(app?.to ?? 0);
  }
  window.close();
});

it("draws on one canvas and adds no element per mark", async () => {
  const elements = async (count: number) => {
    const window = await mount({ computer: crowd(count) });
    expect(window.radar.scene().marks).toHaveLength(count);
    expect($$("canvas")).toHaveLength(1);
    const found = $$("body *").length;
    window.close();
    return found;
  };
  expect(await elements(300)).toBe(await elements(1));
});
