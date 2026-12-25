// @vitest-environment jsdom
// Motion on the injected clock: an arc eases to its new value over the theme's base motion, and is
// there at once under reduced motion; a countdown changes by the minute, by the second in its last five.
import { afterEach, expect, it, vi } from "vitest";
import { CLAUDE, LIMITS, limitsOf, NOW, window } from "./fixtures";
import { $, mount, pass } from "./harness";

afterEach(() => vi.useRealTimers());

const arc = () =>
  Number($(`[data-key="gauge:${CLAUDE}:five_hour"] .arc`).getAttribute("data-value"));
const moved = (percent: number) => {
  const limits = structuredClone(LIMITS);
  limits[0].windows[0].usedPercent = percent;
  return limits;
};

it("arcs ease on the clock, the countdown ticks by the minute and by the second in its last five, and reduced motion steps", async () => {
  const limits = structuredClone(LIMITS);
  const usage = await mount({ motion: 200, limits });
  expect(arc()).toBe(23.5);
  limits.splice(0, limits.length, ...moved(40));
  usage.emit("limits");
  await pass(0);
  expect(arc()).toBeLessThan(30);
  await pass(100, 16);
  expect(arc()).toBeGreaterThan(23.5);
  expect(arc()).toBeLessThan(40);
  await pass(120, 16);
  expect(arc()).toBe(40);

  // Reduced motion: the motion is 0 and the arc is at its value at once.
  vi.useRealTimers();
  const still = structuredClone(LIMITS);
  const steps = await mount({ motion: 0, limits: still });
  still.splice(0, still.length, ...moved(40));
  steps.emit("limits");
  await pass(0);
  expect(arc()).toBe(40);

  // A countdown 5 minutes 30 seconds from its reset: by the minute, then by the second.
  vi.useRealTimers();
  const soon = window({ now: NOW, percent: 50, reset: NOW + 5.5 * 60_000 });
  await mount({ limits: [limitsOf(CLAUDE, "claude", [soon])] });
  const left = () => $(`[data-key="left:${CLAUDE}:five_hour"]`).textContent;
  expect(left()).toBe("6m");
  await pass(29_000, 1000);
  expect(left()).toBe("6m");
  await pass(1000, 1000);
  expect(left()).toBe("5m");
  await pass(1000, 1000);
  expect(left()).toBe("4m 59s");
  await pass(1000, 1000);
  expect(left()).toBe("4m 58s");
});
