/**
 * Acceptance tests of #1733 (ADR 0824): while she thinks and her acts are in an app behind the
 * person's, her HUD says so, with a picture of that window while it is covered; nothing of it shows
 * when her acts are in the app in front, once they stop, or after a while with no act behind.
 */
import type { BridgeEvent } from "@endue-ai/bridge";
import { describe, expect, test } from "vitest";
import { ManualClock } from "../clock";
import { Behind, STALE_MS } from "./behind";
import { Hud, type HudHost, type HudView } from "./hud";

const behindEvent = (covered: boolean, picture?: string): BridgeEvent => ({
  event: "computer.behind",
  data: {
    agent: "eris",
    app: "Numbers",
    window: 2211,
    covered,
    ...(picture ? { picture, width: 360, height: 225 } : {}),
  },
});

const activity = (state: "acting" | "stopped", behind?: boolean): BridgeEvent => ({
  event: "computer.activity",
  data: { state, caller: "endue.computer", agent: "eris", ...(behind ? { behind } : {}) },
});

function setup() {
  const clock = new ManualClock();
  const behind = new Behind();
  const sent: Array<HudView | null> = [];
  const host: HudHost = { show: (view) => sent.push(view), reset: () => {}, acts: () => () => {} };
  const hud = new Hud({
    host,
    on: () => true,
    lang: () => "en",
    clock,
    behind: () => {
      const seen = behind.view(clock.now());
      if (!seen) return undefined;
      const text = `Working behind in ${seen.app}`;
      return { text, ...(seen.picture ? { picture: seen.picture } : {}) };
    },
  });
  const hear = (event: BridgeEvent) => {
    behind.heard(event, clock.now());
    hud.refresh();
  };
  return { clock, behind, hud, hear, last: () => sent.at(-1) };
}

describe("her HUD while she works behind the person", () => {
  test("says the app, and pictures its window while it is covered", () => {
    const { hud, hear, last } = setup();
    hud.tick("thinking", null);
    hear(behindEvent(true, "iVBORw0KGgo="));
    expect(last()?.behind).toEqual({
      text: "Working behind in Numbers",
      picture: "data:image/png;base64,iVBORw0KGgo=",
    });
    // The next act comes before the next picture is due: the last one stays while covered.
    hear(behindEvent(true));
    expect(last()?.behind?.picture).toBe("data:image/png;base64,iVBORw0KGgo=");
    // Uncovered, the person sees the window itself.
    hear(behindEvent(false));
    expect(last()?.behind).toEqual({ text: "Working behind in Numbers" });
  });

  test("shows nothing once her acts are in front, stopped, or long past", () => {
    const { clock, hud, hear, last } = setup();
    hud.tick("thinking", null);
    hear(behindEvent(false));
    expect(last()?.behind).toBeDefined();
    hear(activity("acting"));
    expect(last()?.behind).toBeUndefined();

    hear(behindEvent(false));
    hear(activity("acting", true));
    expect(last()?.behind).toBeDefined();
    hear(activity("stopped"));
    expect(last()?.behind).toBeUndefined();

    hear(behindEvent(false));
    clock.advance(STALE_MS + 1);
    hud.refresh();
    expect(last()?.behind).toBeUndefined();
  });

  test("another agent's work behind is not hers", () => {
    const { hud, hear, last } = setup();
    hud.tick("thinking", null);
    hear({ event: "computer.behind", data: { agent: "mira", app: "Numbers", covered: false } });
    expect(last()?.behind).toBeUndefined();
  });
});
