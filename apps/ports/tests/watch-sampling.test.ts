// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { mount } from "./harness";
import { QUARTER, seconds, WATCH, watching } from "./watching";

const FIVE_MINUTES = 5 * 60_000;

describe("watching in the background", () => {
  it("with no watch on and no window, nothing is sampled", async () => {
    const window = await mount({ hidden: true });
    await window.pass(FIVE_MINUTES, QUARTER / 3);
    expect(window.spawned).toEqual([]);
    expect(window.asked).toEqual([]);
    expect(window.notices).toEqual([]);
    window.close();
  });

  it("with a watch on and the window out of sight, one sample every 15 seconds", async () => {
    const window = await watching([WATCH.network()]);
    await window.pass(60_000, 1_000);
    expect(seconds(window)).toEqual([0, 15, 30, 45, 60]);

    // The window's own pace while it shows, and the watches' again once it is out of sight.
    window.show();
    await window.pass(6_000, 500);
    expect(seconds(window).slice(5)).toEqual([62, 64, 66]);
    window.hide();
    await window.pass(30_000, 1_000);
    expect(seconds(window).slice(8)).toEqual([81, 96]);

    // endue.ports.watch-interval sets the pace.
    window.set("watch-interval", 30);
    await window.pass(60_000, 1_000);
    expect(seconds(window).slice(10)).toEqual([126, 156]);
    window.close();
  });

  it("turning the last watch off ends the background samples", async () => {
    const window = await watching([WATCH.network(), { ...WATCH.port(4000), on: false }]);
    await window.pass(30_000, 1_000);
    expect(seconds(window)).toEqual([0, 15, 30]);
    await window.app.watches.turn("network", false);
    const spawned = window.spawned.length;
    await window.pass(FIVE_MINUTES, QUARTER / 3);
    expect(window.spawned).toHaveLength(spawned);
    expect(window.setting("watches")).toEqual([
      { ...WATCH.network(), on: false },
      { ...WATCH.port(4000), on: false },
    ]);
    window.close();
  });
});
