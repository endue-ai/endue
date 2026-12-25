// @vitest-environment jsdom
import { expect, it } from "vitest";
import { projectionOf } from "../ui/geo.js";
import { graphicsFor } from "./graphics";
import { $, $$, createDisk, mount } from "./harness";
import { inUse } from "./places-fixtures";

async function open() {
  const disk = createDisk();
  const { graphics } = graphicsFor("flat");
  const window = await mount({ disk, store: { places: inUse(disk) }, graphics });
  await window.settle();
  await window.stage.globe.ready;
  await window.drawFrames(2);
  return window;
}

const press = (type: string, x: number, y: number) =>
  $("#globe-box").dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }));
const key = (name: string) =>
  $("#globe-box").dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));

/** A click at a place of the earth, as the flat map shows it now. */
function clickAt(window: Awaited<ReturnType<typeof open>>, lon: number, lat: number) {
  const [x, y] = projectionOf("flat", window.stage.globe.look, 640, 480).point(lon, lat);
  press("pointerdown", x, y);
  press("pointerup", x, y);
}

it("drag and arrow keys turn, the wheel and + and - zoom", async () => {
  const window = await open();
  const { look } = window.stage.globe;
  const start = { ...look };
  press("pointerdown", 100, 100);
  press("pointermove", 160, 100);
  press("pointerup", 160, 100);
  expect(look.lon).toBeLessThan(start.lon - 20);
  expect(look.lat).toBe(start.lat);
  // The turned globe is drawn on the next frame.
  const frames = window.stage.globe.stats().frames;
  await window.drawFrames(1);
  expect(window.stage.globe.stats().frames).toBe(frames + 1);
  const lon = look.lon;
  key("ArrowRight");
  expect(look.lon).toBeCloseTo(lon + 10);
  key("ArrowUp");
  expect(look.lat).toBeCloseTo(start.lat + 10);
  key("ArrowDown");
  key("+");
  expect(look.zoom).toBeCloseTo(1.25);
  key("-");
  expect(look.zoom).toBeCloseTo(1);
  $("#globe-box").dispatchEvent(
    new WheelEvent("wheel", { deltaY: -200, bubbles: true, cancelable: true }),
  );
  expect(look.zoom).toBeGreaterThan(1.2);
  window.close();
});

it("a click on a place or country filters the list, and a focused row lights its arc", async () => {
  const window = await open();
  const listed = () => $$("#places .traffic-row").map((row) => row.dataset.id ?? "");
  expect(listed()).toHaveLength(4);
  // Tokyo: the place, and its destination chosen.
  clickAt(window, 139.69, 35.69);
  await window.settle();
  expect(listed()).toHaveLength(1);
  expect(listed()[0]).toMatch(/198\.51\.100\.7$/);
  expect($("#filtered").hidden).toBe(false);
  expect($("#filtered p").textContent).toBe("Only Around Tokyo, Japan is shown.");
  // A second click clears it.
  clickAt(window, 139.69, 35.69);
  await window.settle();
  expect(listed()).toHaveLength(4);
  expect($("#filtered").hidden).toBe(true);
  // Inside Japan, away from Tokyo: the country.
  clickAt(window, 141.35, 43.06);
  await window.settle();
  expect(window.stage.view.state.filter).toEqual({ kind: "country", value: "JP" });
  expect(listed()).toHaveLength(1);
  expect($("#filtered p").textContent).toBe("Only Japan is shown.");
  $("#filtered button").click();
  await window.settle();
  expect(listed()).toHaveLength(4);

  // The rows are in the list's order, each a button Tab reaches; the one with the focus lights its arc.
  const buttons = $$("#places .traffic-row button");
  expect(buttons.map((button) => button.closest("li")?.dataset.id)).toEqual(
    window.stage.rows().map(({ id }) => id),
  );
  for (const button of buttons) {
    expect(button.tabIndex).toBe(0);
    button.focus();
    await window.settle();
    const id = button.closest("li")?.dataset.id;
    expect(
      window.stage.globe
        .scene()
        .arcs.filter((arc) => arc.lit)
        .map((arc) => arc.id),
    ).toEqual([id]);
  }
  window.close();
});
