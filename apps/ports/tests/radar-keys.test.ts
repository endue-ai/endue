// @vitest-environment jsdom
import { expect, it } from "vitest";
import { linux } from "../../owners/tests/fixtures";
import { layout } from "../ui/radar.js";
import { step } from "../ui/radar-keys.js";
import { $, $$, computer, crowd, mount, press, START, view } from "./harness";

const ARROWS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

it("arrow keys walk sectors and rings, every mark is reached, and Enter opens its detail", async () => {
  for (const machine of [computer(), computer(linux), crowd(60)]) {
    const window = await mount({ computer: machine });
    const placed = layout(window.app.state.rows, { width: 600, height: 600, now: START });
    const first = step(placed, undefined, "ArrowRight");
    const reached = new Set([first]);
    for (const id of reached) for (const key of ARROWS) reached.add(step(placed, id, key));
    expect(reached).toEqual(new Set(placed.marks.map(({ id }) => id)));
    const mark = (id: string | undefined) => placed.marks.find((one) => one.id === id);
    // Up goes outward in a sector, right to the next sector.
    for (const { id, sector, distance } of placed.marks) {
      const out = mark(step(placed, id, "ArrowUp"));
      expect(out?.sector).toBe(sector);
      expect(out?.distance).toBeGreaterThanOrEqual(distance);
      const next = mark(step(placed, id, "ArrowRight"));
      expect(next?.sector).toBe((sector + 1) % placed.sectors.length);
    }
    window.close();
  }

  const window = await mount();
  const canvas = $("canvas");
  canvas.focus();
  press("ArrowRight", canvas);
  press("ArrowUp", canvas);
  const current = window.radar.scene().current;
  const row = window.app.state.rows.find(({ id }) => id === current);
  expect(row).toBeDefined();
  expect($("#detail").hidden).toBe(true);
  press("Enter", canvas);
  expect($("#detail").hidden).toBe(false);
  expect(window.app.state.selected).toBe(current);
  expect($("#detail").textContent).toContain(`Port ${row?.port}`);
  // Escape closes it and gives the keys back.
  press("Escape", document.activeElement ?? document.body);
  expect($("#detail").hidden).toBe(true);
  expect(document.activeElement).toBe(canvas);
  window.close();
});

it("a mark is announced with the same words as its list row", async () => {
  for (const language of ["en", "ko"]) {
    const window = await mount({ language });
    const canvas = $("canvas");
    canvas.focus();
    const heard = new Map<string, string>();
    for (const key of ["", ...ARROWS.flatMap((arrow) => Array(8).fill(arrow)), ...ARROWS]) {
      if (key) press(key, canvas);
      heard.set(window.radar.scene().current ?? "", $("#said").textContent ?? "");
    }
    view("list");
    const rows = $$("#rows [data-id]");
    expect(rows).toHaveLength(7);
    for (const row of rows) {
      const label = row.getAttribute("aria-label");
      expect(label).toBeTruthy();
      const said = heard.get(row.dataset.id ?? "");
      if (said !== undefined) expect(said).toBe(label);
    }
    expect(heard.size).toBeGreaterThan(3);
    window.close();
  }
});
