// @vitest-environment jsdom
import { expect, it } from "vitest";
import { computer, listening, take } from "./harness";
import { QUARTER, told, WATCH, watching } from "./watching";

const MINUTE = 60_000;

it("left behind is told only when PT-01 says left and a threshold is crossed", async () => {
  const window = await watching([WATCH.age(30), WATCH.memory(500)], computer());
  // A server in the desk's terminal tab: not left, however old and large it grows.
  const held = {
    ppid: 620,
    command: "node big.js",
    rss: 900 * 1024,
    started: "Fri Nov 20 08:00:00 2026",
  };
  take(window.computer, listening(940, [4400], held));
  await window.pass(29 * MINUTE, QUARTER);
  // The fixture's 810 is left, under 30 minutes and under 500 MB: nothing yet.
  expect(window.notices).toEqual([]);

  await window.pass(MINUTE, QUARTER);
  expect(told(window)).toEqual([
    {
      title: "node was left behind",
      body: "What started it is gone, but it still listens from the app folder. It holds 60 MB and was left 30 minutes ago.",
    },
  ]);
  await window.pass(10 * MINUTE, QUARTER);
  expect(window.notices).toHaveLength(1);

  // One that holds more than 500 MB is told at the next sample, whatever its age.
  take(window.computer, listening(950, [4200], { command: "node worker.js", rss: 600 * 1024 }));
  await window.pass(QUARTER, QUARTER);
  expect(told(window)[1]?.title).toBe("node was left behind");
  expect(told(window)[1]?.body).toContain("600 MB");
  await window.pass(10 * MINUTE, QUARTER);
  expect(window.notices).toHaveLength(2);
  window.close();
});
