// @vitest-environment jsdom
import { expect, it } from "vitest";
import { graphicsFor, type Mode } from "./graphics";
import { $, $$, createDisk, mount } from "./harness";
import { inUse } from "./places-fixtures";

/** A window forced to one way of drawing: what it drew with, said, listed and modelled. */
async function drawnWith(mode: Mode) {
  const disk = createDisk();
  const { graphics, drawn } = graphicsFor(mode);
  const window = await mount({ disk, store: { places: inUse(disk) }, graphics });
  await window.settle();
  const used = await window.stage.globe.ready;
  await window.drawFrames(2);
  const result = {
    used,
    drawn,
    about: $("#drawn").hidden ? "" : $("#drawn").textContent,
    list: $$("#places .traffic-row").map((row) => row.textContent),
    model: window.stage
      .rows()
      .map(({ id, rateIn, rateOut, point }) => ({ id, rateIn, rateOut, point })),
    canvases: $$("#globe-box canvas").length,
  };
  window.close();
  return result;
}

/** The same window with nothing to draw with, made once, after the test before it is closed. */
let none: ReturnType<typeof drawnWith> | undefined;
const plain = () => {
  none ??= drawnWith("none");
  return none;
};

it("with WebGPU it draws with WebGPU", async () => {
  const gpu = await drawnWith("webgpu");
  expect(gpu.used).toBe("webgpu");
  expect(gpu.about).toBe("The globe is drawn with WebGPU.");
  expect(gpu.drawn.gpu).toContain("draw");
  expect(gpu.drawn.gl).toEqual([]);
  expect(gpu.drawn.flat).toEqual([]);
  // The owners' letters are on a 2D canvas over it.
  expect(gpu.canvases).toBe(2);
  expect(gpu.drawn.text).toContain("fillText");
  expect(gpu.list).toEqual((await plain()).list);
  expect(gpu.model).toEqual((await plain()).model);
});

it("without WebGPU it draws with WebGL2", async () => {
  const gl = await drawnWith("webgl2");
  expect(gl.used).toBe("webgl2");
  expect(gl.about).toBe("The globe is drawn with WebGL2.");
  expect(gl.drawn.gl).toContain("drawArrays");
  expect(gl.drawn.gpu).toEqual([]);
  expect(gl.list).toEqual((await plain()).list);
  expect(gl.model).toEqual((await plain()).model);
});

it("without either it draws the flat map on a 2D canvas", async () => {
  const flat = await drawnWith("flat");
  expect(flat.used).toBe("flat");
  expect(flat.about).toBe("WebGPU and WebGL2 are not here, so a flat map is drawn on a 2D canvas.");
  expect(flat.drawn.flat).toContain("stroke");
  expect(flat.drawn.flat).toContain("fillText");
  expect(flat.canvases).toBe(1);
  expect(flat.list).toEqual((await plain()).list);
  expect(flat.model).toEqual((await plain()).model);
  // With none of them, the list alone shows the destinations, and says so.
  expect((await plain()).used).toBe("none");
  expect((await plain()).about).toBe(
    "Nothing can be drawn here, so the list alone shows the destinations.",
  );
  expect((await plain()).list).toHaveLength(4);
});
