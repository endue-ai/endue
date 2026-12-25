// @vitest-environment jsdom
import { expect, it } from "vitest";
import { listed, listening, mount, view, withMore } from "./harness";

it("hidden, it samples nothing", async () => {
  const window = await mount({ hidden: true });
  await window.pass(30_000, 500);
  expect(window.spawned).toEqual([]);
  expect(window.asked).toEqual([]);
  expect(window.clock.pending()).toBe(0);

  window.show();
  await window.pass(4_000);
  const [programs, sources] = [window.spawned.length, window.asked.length];
  expect(window.samples()).toHaveLength(3);
  window.hide();
  await window.pass(30_000, 500);
  expect(window.spawned).toHaveLength(programs);
  expect(window.asked).toHaveLength(sources);
  expect(window.clock.pending()).toBe(0);
  window.close();

  // A sample under way when the window goes out of sight is given up, its programs stopped.
  const slow = await mount();
  slow.computer.slow = { ps: 1000 };
  await slow.pass(2_500);
  const before = slow.spawned.length;
  slow.hide();
  await slow.pass(10_000, 500);
  expect(slow.killed.length).toBeGreaterThan(0);
  expect(slow.spawned).toHaveLength(before);
  slow.close();
});

it("visible, it samples once every 2 seconds and never overlaps a sample that runs long", async () => {
  const window = await mount();
  await window.pass(6_000);
  expect(window.samples()).toEqual([0, 2_000, 4_000, 6_000]);

  // One that takes 5 seconds puts the next off until it ends.
  window.computer.slow = { ps: 5_000 };
  await window.pass(2_000);
  expect(window.samples().at(-1)).toBe(8_000);
  await window.pass(4_900);
  expect(window.samples().at(-1)).toBe(8_000);
  window.computer.slow = {};
  await window.pass(1_100);
  expect(window.samples().slice(4)).toEqual([8_000, 13_000]);

  // The setting is the pace, from the sample it changes on.
  window.set("interval", 5);
  await window.pass(11_000);
  expect(window.samples().slice(5)).toEqual([13_000, 18_000, 23_000]);
  for (const wrong of [0, 31, "often", null]) {
    window.set("interval", wrong);
    const taken = window.samples().length;
    await window.pass(2_000);
    expect(window.samples().length - taken, String(wrong)).toBe(1);
  }
  window.close();
});

it("a listener that appears gets the arrival ring once, and one that disappears leaves both views in the same sample", async () => {
  const window = await mount({ motion: 400 });
  const rings = () => window.radar.scene().rings.map(({ id }) => id);
  const marks = () => window.radar.scene().marks.map(({ id }) => id);
  // The first sample is what there was already.
  expect(rings()).toEqual([]);

  const more = withMore(listening(900, [4200], { started: "Sun Nov 29 08:59:59 2026" }));
  Object.assign(window.computer, {
    ...{ processes: more.processes, listeners: more.listeners, folders: more.folders },
  });
  await window.pass(2_000);
  const id = window.app.state.rows.find(({ port }) => port === 4200)?.id;
  expect(rings()).toEqual([id]);
  for (let at = 0; at < 120; at += 1) window.draw();
  expect(rings()).toEqual([]);
  await window.pass(2_000);
  expect(rings()).toEqual([]);

  Object.assign(window.computer, withMore());
  const before = window.samples().length;
  await window.pass(2_000);
  const taken = window.samples().length;
  expect(taken).toBeGreaterThan(before);
  expect(marks()).not.toContain(id);
  view("list");
  expect(listed()).not.toContain(id);
  expect(listed()).toHaveLength(7);
  expect(window.samples()).toHaveLength(taken);
  // The log says what came and went, by port, pid and kind.
  const logged = window.logs.map(({ message, fields }) => `${message} ${JSON.stringify(fields)}`);
  expect(logged.filter((line) => line.includes("4200"))).toHaveLength(2);
  window.close();
});
