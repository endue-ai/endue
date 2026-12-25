// @vitest-environment jsdom
import { expect, it } from "vitest";
import { HEAD, macos } from "./fixtures";
import { graphicsFor } from "./graphics";
import { $, createDisk, mount } from "./harness";
import { inUse } from "./places-fixtures";

async function open(more: { reduced?: boolean } = {}) {
  const disk = createDisk();
  const { graphics, drawn } = graphicsFor("webgl2");
  const window = await mount({ disk, store: { places: inUse(disk) }, graphics, ...more });
  await window.settle();
  await window.stage.globe.ready;
  return { window, drawn };
}

/** Let time pass, drawing each frame asked for as it comes. */
async function run(window: Awaited<ReturnType<typeof mount>>, ms: number) {
  for (let left = ms; left > 0; left -= 250) {
    await window.pass(250, 250);
    await window.drawFrames(1);
  }
}

it("at rest no frame is requested for ten seconds", async () => {
  const { window } = await open();
  window.computer.connections = `${HEAD}\n`;
  // The arcs fade for 30 seconds after their last byte, drawn frame by frame, then are gone.
  const before = window.framesAsked();
  await run(window, 20_000);
  expect(window.framesAsked() - before).toBeGreaterThan(40);
  await run(window, 12_000);
  expect(window.stage.globe.scene().arcs).toHaveLength(0);
  await run(window, 1_000);
  const rested = window.framesAsked();
  await run(window, 10_000);
  expect(window.framesAsked()).toBe(rested);
  window.close();
});

it("hidden, it draws nothing", async () => {
  const { window, drawn } = await open();
  await run(window, 1_000);
  window.hide();
  await window.settle();
  drawn.gl.length = 0;
  const asked = window.framesAsked();
  window.stage.view.set({ sort: "total" });
  window.computer.connections = macos.looks[1] ?? "";
  await run(window, 5_000);
  expect(window.framesAsked()).toBe(asked);
  expect(drawn.gl.filter((call) => call === "drawArrays")).toEqual([]);
  // Shown again, what changed is drawn.
  window.show();
  await window.settle();
  expect(window.framesAsked()).toBe(asked + 1);
  await window.drawFrames(1);
  expect(drawn.gl.filter((call) => call === "drawArrays")).toHaveLength(1);
  window.close();
});

it("under reduced motion no animation is scheduled", async () => {
  const { window } = await open({ reduced: true });
  await window.drawFrames(5);
  const scene = window.stage.globe.scene();
  expect(scene.arcs.length).toBe(4);
  expect(scene.pulses).toBe(0);
  expect(scene.animating).toBe(false);
  for (const arc of scene.arcs) expect(arc.alpha).toBe(1);
  for (const ring of scene.rings) expect(ring.age).toBe(0);
  // A change is drawn once, and asks for nothing after.
  window.computer.connections = macos.looks[1] ?? "";
  await window.pass(2_000);
  const asked = window.framesAsked();
  await window.drawFrames(10);
  expect(window.framesAsked()).toBe(asked);
  // Arcs appear and disappear: whole until they go.
  window.computer.connections = `${HEAD}\n`;
  await run(window, 29_000);
  expect(window.stage.globe.scene().arcs.every((arc) => arc.alpha === 1)).toBe(true);
  await run(window, 2_000);
  expect(window.stage.globe.scene().arcs).toHaveLength(0);
  window.close();
});

it("Follow turns to each new destination and is off under reduced motion", async () => {
  const { window } = await open();
  await run(window, 2_000);
  const follow = $<HTMLButtonElement>("#follow");
  follow.click();
  expect(follow.getAttribute("aria-pressed")).toBe("true");
  const { look } = window.stage.globe;
  const before = { lon: look.lon, lat: look.lat };
  // make reaches Sample Cloud for its run for the first time: Tokyo.
  window.computer.connections = macos.looks[1] ?? "";
  await window.pass(2_000);
  await window.drawFrames(80);
  expect(look.lon).not.toBeCloseTo(before.lon);
  expect(look.lon).toBeCloseTo(139.69, 0);
  expect(look.lat).toBeCloseTo(35.69, 0);
  window.close();

  const reduced = await open({ reduced: true });
  const button = $<HTMLButtonElement>("#follow");
  expect(button.disabled).toBe(true);
  button.click();
  const still = { ...reduced.window.stage.globe.look };
  reduced.window.computer.connections = macos.looks[1] ?? "";
  await reduced.window.pass(2_000);
  await reduced.window.drawFrames(80);
  expect(reduced.window.stage.globe.look).toEqual(still);
  expect(reduced.window.stage.globe.following()).toBe(false);
  reduced.window.close();
});
