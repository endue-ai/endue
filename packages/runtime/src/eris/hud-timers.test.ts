/**
 * Acceptance tests of #1315 (JV-18): her promises on the HUD. A running timer counts down on it
 * (the page counts from its end time), with Listening off too unless `desk.eris.hud` is off, and
 * goes when cancelled; the card of a promise told while her voice was held shows for a while and
 * opens a HUD the person had closed.
 */
import { describe, expect, test } from "vitest";
import { ManualClock } from "../clock";
import { PromiseHub } from "../promise/hub";
import { Hud, type HudHost, type HudView } from "./hud";

function setup(opts: { listening?: boolean; allowed?: boolean } = {}) {
  const clock = new ManualClock();
  const sent: Array<HudView | null> = [];
  const host: HudHost = {
    show: (view) => sent.push(view),
    reset: () => {},
    acts: () => () => {},
  };
  const promises = new PromiseHub();
  let allowed = opts.allowed ?? true;
  const hud = new Hud({
    host,
    on: () => opts.listening === true,
    lang: () => "ko",
    clock,
    promises,
    allowed: () => allowed,
  });
  promises.watch(() => hud.promises());
  return {
    clock,
    hud,
    promises,
    last: () => sent.at(-1),
    sent,
    allow: (value: boolean) => {
      allowed = value;
      hud.refresh();
    },
  };
}

describe("her promises on the HUD", () => {
  test("a running timer counts down on the HUD, with Listening off too, and goes when cancelled", () => {
    const { clock, promises, last, allow } = setup();
    const at = clock.now() + 5 * 60_000;
    promises.setTimers([{ id: "p1", label: "5분 타이머", at, length: 5 * 60_000 }]);
    expect(last()).toMatchObject({
      ring: "timer",
      line: "",
      timers: [{ label: "5분 타이머", at, length: 5 * 60_000 }],
    });
    // The page counts down from the end time: nothing is sent each second.
    const count = setup();
    count.promises.setTimers([{ id: "p1", label: "5분 타이머", at, length: 5 * 60_000 }]);
    const before = count.sent.length;
    count.clock.advance(1000);
    count.hud.refresh();
    expect(count.sent.length).toBe(before);
    // desk.eris.hud off hides it.
    allow(false);
    expect(last()).toBeNull();
    allow(true);
    expect(last()?.timers).toHaveLength(1);
    promises.setTimers([]);
    expect(last()).toBeNull();
  });

  test("a due card shows while her voice is held, for a while, and opens a closed HUD", () => {
    const { clock, hud, promises, last } = setup();
    hud.act({ act: "close" });
    promises.show("보고서 내라고 하셨던 시간이에요.", clock.now());
    expect(last()).toMatchObject({ ring: "due", line: "보고서 내라고 하셨던 시간이에요." });
    clock.advance(31_000);
    expect(last()).toBeNull();
  });

  test("timers ride along with her turn while she talks", () => {
    const { clock, hud, promises, last } = setup({ listening: true });
    promises.setTimers([
      { id: "p1", label: "라면 타이머", at: clock.now() + 60_000, length: 180_000 },
    ]);
    hud.woke();
    hud.tick("listening", null);
    expect(last()).toMatchObject({ ring: "listening", timers: [{ label: "라면 타이머" }] });
  });
});
