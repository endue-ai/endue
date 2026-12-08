// @vitest-environment jsdom
import { expect, it } from "vitest";
import { linux } from "../../owners/tests/fixtures";
import { layout } from "../ui/radar.js";
import { labelsOf } from "../ui/radar-labels.js";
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

it("puts each port's number nearer to its own mark than to any other", () => {
  const mark = (port: number, x: number, y: number) => ({
    ...{ id: String(port), x, y, size: 8, row: { port } },
  });
  // The number of 17321 fits beside its mark, but there it is against the mark of 9000.
  const marks = [mark(17321, 230, 100), mark(9000, 210, 120), mark(8080, 250, 100)];
  const labels = labelsOf(marks, [], 400);
  expect(labels.size).toBe(3);
  for (const own of marks) {
    const by = labels.get(own.id) ?? { x: 0, y: 0 };
    const half = { w: String(own.row.port).length * 3.25, h: 7 };
    const away = marks.map(({ id, x, y, size }) => {
      const dx = Math.max(0, Math.abs(own.x + by.x - x) - half.w);
      const dy = Math.max(0, Math.abs(own.y + by.y - y) - half.h);
      return { id, gap: Math.hypot(dx, dy) - size };
    });
    expect(away.sort((a, b) => a.gap - b.gap)[0]?.id).toBe(own.id);
  }
});
