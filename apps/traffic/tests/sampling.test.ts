// @vitest-environment jsdom
import { expect, it } from "vitest";
import { mount } from "./harness";

it("hidden with nothing watching, no reader runs in five minutes", async () => {
  const window = await mount({ hidden: true });
  await window.pass(300_000, 1_000);
  expect(window.spawned).toEqual([]);
  expect(window.calls).not.toContain("proc.spawn");
  expect(window.clock.pending()).toBe(0);

  // Nor once it was in sight and is not any more.
  window.show();
  await window.pass(4_000);
  const taken = window.spawned.length;
  expect(window.samples()).toHaveLength(3);
  window.hide();
  await window.pass(300_000, 1_000);
  expect(window.spawned).toHaveLength(taken);
  window.close();
});

it("visible, it samples every endue.traffic.interval seconds and never overlaps a slow sample", async () => {
  const window = await mount();
  await window.pass(6_000);
  expect(window.samples()).toEqual([0, 2_000, 4_000, 6_000]);

  // One that takes 5 seconds puts the next off until it ends.
  window.computer.slow = { nettop: 5_000 };
  await window.pass(2_000);
  expect(window.samples().at(-1)).toBe(8_000);
  // Nor does another pace or a window that comes back start one beside it.
  window.set("interval", 1);
  window.show();
  await window.pass(4_900);
  expect(window.samples().at(-1)).toBe(8_000);
  window.computer.slow = {};
  window.set("interval", 2);
  await window.pass(1_100);
  expect(window.samples().slice(4)).toEqual([8_000, 13_000]);

  window.set("interval", 5);
  await window.pass(11_000);
  expect(window.samples().slice(5)).toEqual([13_000, 18_000, 23_000]);
  window.close();

  for (const [interval, every] of [
    [undefined, 2],
    [1, 1],
    [30, 30],
    [0, 2],
    [31, 2],
    [1.5, 2],
    ["often", 2],
  ] as const) {
    const one = await mount({ settings: { interval } });
    await one.pass(every * 2_000);
    expect(one.samples(), String(interval)).toEqual([0, every * 1_000, every * 2_000]);
    one.close();
  }
});

it("hidden with a watch on, it samples every 15 seconds", async () => {
  let on = true;
  const window = await mount({ hidden: true, watching: () => on, settings: { interval: 30 } });
  await window.pass(61_000, 500);
  expect(window.samples()).toEqual([0, 15_000, 30_000, 45_000, 60_000]);

  on = false;
  window.hide();
  await window.pass(60_000, 500);
  expect(window.samples()).toHaveLength(5);
  window.close();
});
