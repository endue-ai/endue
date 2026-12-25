// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { layerAt, openLayer } from "./layer";

const view = { width: 400, height: 600 };
const at = (top: number, left = 20, width = 200) => ({
  top,
  left,
  bottom: top + 40,
  right: left + width,
});

describe("where a panel stands", () => {
  it("is under its anchor, on the edge asked for", () => {
    expect(layerAt(at(100), { width: 200, height: 300 }, view)).toMatchObject({
      left: 20,
      top: 144,
    });
    expect(layerAt(at(100), { width: 120, height: 300 }, view, "end")).toMatchObject({ left: 100 });
  });

  it("is over it when only there it has room", () => {
    expect(layerAt(at(500), { width: 200, height: 300 }, view)).toMatchObject({ top: 196 });
  });

  it("stays in the window: beside its edges, and no higher than the larger side", () => {
    expect(layerAt(at(100, 350, 40), { width: 200, height: 100 }, view).left).toBe(192);
    expect(layerAt(at(100, -60), { width: 200, height: 100 }, view).left).toBe(8);
    expect(layerAt(at(300), { width: 200, height: 900 }, view)).toMatchObject({
      top: 8,
      most: 288,
    });
    expect(layerAt(at(200), { width: 200, height: 900 }, view)).toMatchObject({
      top: 244,
      most: 348,
    });
    // A panel wider than the window begins at its start.
    expect(layerAt(at(100), { width: 700, height: 100 }, view).left).toBe(8);
  });
});

it("shows and hides the panel where the engine has no top layer", () => {
  document.body.innerHTML = `<button></button><div hidden></div>`;
  const [button, panel] = [...document.body.children] as [HTMLElement, HTMLElement];
  const layer = openLayer(panel, button);
  expect(panel.hidden).toBe(false);
  layer.place();
  layer.close();
  expect(panel.hidden).toBe(true);
});
