/**
 * Her teaching marks on the HUD (ADR 0787): while some stay on the screen it shows how many, with
 * Listening off too unless `desk.eris.hud` is off, beside her turn when one runs; its Clear asks the
 * desk to clear them, and it goes once none stay.
 */
import { describe, expect, test, vi } from "vitest";
import { ManualClock } from "../clock";
import { Hud, type HudAct, type HudHost, type HudView } from "./hud";

function setup(opts: { listening?: boolean } = {}) {
  const sent: Array<HudView | null> = [];
  const acts = new Set<(act: HudAct) => void>();
  const host: HudHost = {
    show: (view) => sent.push(view),
    reset: () => {},
    acts: (listener) => {
      acts.add(listener);
      return () => acts.delete(listener);
    },
  };
  let marks = 0;
  let allowed = true;
  const unmark = vi.fn(() => {
    marks = 0;
    hud.refresh();
  });
  const hud = new Hud({
    host,
    on: () => opts.listening === true,
    lang: () => "ko",
    clock: new ManualClock(),
    allowed: () => allowed,
    marks: () => marks,
    unmark,
  });
  return {
    hud,
    unmark,
    last: () => sent.at(-1),
    sent,
    mark: (count: number) => {
      marks = count;
      hud.refresh();
    },
    allow: (value: boolean) => {
      allowed = value;
      hud.refresh();
    },
    press: (act: HudAct) => {
      for (const listener of acts) listener(act);
    },
  };
}

describe("her teaching marks on the HUD", () => {
  test("shows how many stay, with Listening off too, and goes once none do", () => {
    const { last, mark, sent } = setup();
    mark(3);
    expect(last()).toEqual({
      ring: "marks",
      heard: "",
      line: "",
      follow: 0,
      choices: [],
      lang: "ko",
      marks: 3,
    });
    mark(0);
    expect(last()).toBeNull();
    expect(sent).toHaveLength(2);
  });

  test("Clear on it asks the desk to clear them", () => {
    const { last, mark, press, unmark } = setup();
    mark(2);
    press({ act: "unmark" });
    expect(unmark).toHaveBeenCalledTimes(1);
    expect(last()).toBeNull();
  });

  test("rides along with her turn, and stays away while the HUD setting is off", () => {
    const { hud, last, mark, allow } = setup({ listening: true });
    mark(1);
    hud.woke();
    hud.tick("listening", null);
    expect(last()).toMatchObject({ ring: "listening", marks: 1 });
    allow(false);
    expect(last()?.marks).toBeUndefined();
  });
});
