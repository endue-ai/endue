// @vitest-environment jsdom
import { expect, it } from "vitest";
import { createMotion } from "../ui/motion.js";
import { layout } from "../ui/radar.js";
import { mount } from "./harness";

it("under reduced motion nothing animates", async () => {
  const window = await mount({ motion: 0 });
  expect(window.paint.paints()).toBe(window.samples().length);
  await window.pass(6_000);
  expect(window.samples()).toHaveLength(4);
  // No frame was ever asked for, and each sample drew the canvas once, where the marks belong.
  expect(window.asking()).toBe(0);
  expect(window.paint.paints()).toBe(4);
  expect(window.radar.scene()).toMatchObject({ sweep: null, rings: [] });
  window.close();
});

it("takes no frame between samples once its motion has settled", async () => {
  const window = await mount({ motion: 400 });
  expect(window.waiting()).toBe(1);
  expect(window.radar.scene().sweep).not.toBeNull();
  let drawn = 0;
  while (window.waiting() > 0 && drawn < 1000) {
    window.draw();
    drawn += 1;
  }
  // The sweep turns once in under two seconds, and then the canvas rests.
  expect(drawn * 16).toBeLessThan(2_000);
  expect(drawn).toBeGreaterThan(10);
  expect(window.radar.scene().sweep).toBeNull();
  const [asked, paints] = [window.asking(), window.paint.paints()];
  window.computer.slow = { ps: 60_000 };
  await window.pass(1_000);
  for (let at = 0; at < 30; at += 1) window.draw();
  expect([window.asking(), window.paint.paints()]).toEqual([asked, paints]);

  // Out of sight in the middle of a turn, it asks for none.
  const other = await mount({ motion: 400 });
  other.hide();
  expect(other.waiting()).toBe(0);
  await other.pass(5_000);
  expect(other.waiting()).toBe(0);
  other.close();
  window.close();
});

it("draws where everything ends up, even when the turn runs out during a drawing", () => {
  let now = 0;
  const waiting: Array<() => void> = [];
  let drawn: unknown;
  const motion = createMotion({
    clock: { now: () => now },
    frames: { request: (fn) => waiting.push(fn), cancel: () => {} },
    slow: () => 400,
    draw() {
      drawn = motion.scene().sweep;
      // Painting takes a while, and the last moment of the turn may pass in it.
      now += 9;
    },
  });
  motion.sample(layout([], { width: 100, height: 100, now }));
  now = 1_195;
  for (let next = waiting.shift(); next; next = waiting.shift()) next();
  expect(drawn).toBeNull();
});
