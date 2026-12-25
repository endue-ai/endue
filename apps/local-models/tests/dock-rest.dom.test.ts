// @vitest-environment jsdom
// The dock with no model loaded: it says so, and over a minute it runs no program, asks no server
// and asks for no frame.
import "./english";
import { afterEach, expect, it } from "vitest";
import { type MountedDock, mountDock } from "./dock-harness.js";

let mounted: MountedDock | undefined;
afterEach(async () => {
  await mounted?.close();
  mounted = undefined;
});

it("with no model loaded the dock says so and asks for nothing", async () => {
  mounted = await mountDock({ servers: [], motion: "full" });
  const m = mounted;
  await m.begin();
  const empty = m.dock.el.querySelector<HTMLElement>(".lm-dock-empty");
  expect(empty?.hidden).toBe(false);
  expect(empty?.textContent).toBe("No model is loaded");
  expect(m.rowKeys()).toEqual([]);
  const spawned = m.spawns().length;
  const requests = m.fake.requests.length;
  const asked = m.frames.asked;
  await m.pass(60_000, 1000);
  expect(m.spawns().length).toBe(spawned);
  expect(m.fake.requests.length).toBe(requests);
  expect(m.frames.asked).toBe(asked);
  expect(m.live.latest()).toBeUndefined();
});
