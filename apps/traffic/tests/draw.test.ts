// @vitest-environment jsdom
import { expect, it } from "vitest";
import { drawCalls, graphicsFor, type Mode, manyOn } from "./graphics";
import { createDisk, mount } from "./harness";
import { inUse } from "./places-fixtures";

/** A thousand destinations or two make a window slow to build in jsdom; the tests count, never time. */
const SLOW = 30_000;

/**
 * A window on a computer with `count` destinations, `moving` of them moving bytes, after a second look;
 * and what its next frame asked of the way of drawing.
 */
async function frameOf(mode: Mode, count: number, moving: number) {
  const disk = createDisk();
  const { graphics, drawn } = graphicsFor(mode);
  const window = await mount({
    disk,
    store: { places: inUse(disk) },
    graphics,
    computer: manyOn(count, moving, 1),
  });
  await window.settle();
  await window.stage.globe.ready;
  window.computer.connections = manyOn(count, moving, 2).connections;
  await window.pass(2_000);
  await window.drawFrames(3);
  for (const list of Object.values(drawn)) list.length = 0;
  await window.pass(16, 16);
  await window.drawFrames(1);
  const scene = window.stage.globe.scene();
  const outside = [...document.body.querySelectorAll("*")].filter(
    (el) => !el.closest("#places"),
  ).length;
  const result = { calls: drawCalls(drawn), scene, stats: window.stage.globe.stats(), outside };
  window.close();
  return result;
}

it("draw calls do not grow with the arc count", { timeout: SLOW }, async () => {
  for (const mode of ["webgpu", "webgl2"] as const) {
    const few = await frameOf(mode, 1_000, 30);
    const many = await frameOf(mode, 1_000, 300);
    expect(few.scene.arcs.filter((arc) => arc.pulses > 0)).toHaveLength(30);
    expect(many.scene.arcs.filter((arc) => arc.pulses > 0)).toHaveLength(300);
    expect(few.calls[mode]).toBeGreaterThan(0);
    expect(many.calls[mode]).toBe(few.calls[mode]);
    expect(many.stats.vertices).toBeGreaterThan(few.stats.vertices);
  }
});

it("adds no element per arc", { timeout: SLOW }, async () => {
  const few = await frameOf("webgl2", 1_000, 30);
  const many = await frameOf("webgl2", 1_000, 300);
  expect(many.outside).toBe(few.outside);
  const flat = await frameOf("flat", 1_000, 30);
  const flatMany = await frameOf("flat", 1_000, 300);
  expect(flatMany.outside).toBe(flat.outside);
});

it("builds a frame in one pass", { timeout: SLOW }, async () => {
  for (const mode of ["webgpu", "flat"] as const) {
    const one = await frameOf(mode, 1_000, 100);
    const two = await frameOf(mode, 2_000, 100);
    expect(one.stats.steps).toBeGreaterThanOrEqual(1_000);
    expect(two.stats.steps).toBeLessThanOrEqual(2 * one.stats.steps);
  }
});
