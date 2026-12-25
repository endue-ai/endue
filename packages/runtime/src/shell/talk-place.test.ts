// @vitest-environment jsdom
// The talk pill moves where the person drags it (desk.shell.talk-place): folded by the pill itself,
// open by its grip only, kept inside the app as it grows, its lists below it when it sits high up;
// a double-click on the grip or desk.shell.talk-home puts it back on the bottom edge.
import { afterEach, describe, expect, it } from "vitest";
import { ManualClock } from "../clock";
import type { CommandSpec } from "../commands";
import { Settings } from "../settings";
import { Attachments } from "./attachments";
import { mountComposer } from "./Composer";
import type { ShellCtx } from "./context";
import { t } from "./copy";
import { emptyState, Store } from "./state";
import { mountTalkChrome } from "./TalkChrome";
import { PLACE, pillBox, pillSize, placeAt, placeOf } from "./talk-place";
import { Ticker } from "./ticker";

const APP = { vw: 1440, vh: 900 };

describe("where the pill is drawn", () => {
  it("at rest 440 by 40, under the pointer 560 by 40, open 640 by 48 (ADR 0729)", () => {
    expect(pillSize("idle", 1440)).toEqual({ w: 440, h: 40 });
    expect(pillSize("hover", 1440)).toEqual({ w: 560, h: 40 });
    // No wider than the app leaves beside the bars.
    expect(pillSize("idle", 600)).toEqual({ w: 320, h: 40 });
    expect(pillSize("hover", 600)).toEqual({ w: 320, h: 40 });
    expect(pillSize("edit", 1440)).toEqual({ w: 640, h: 48 });
    expect(pillSize("edit", 360, 700)).toEqual({ w: 344, h: 48 });
    expect(pillSize("edit", 800)).toEqual({ w: 520, h: 48 });
  });

  it("folded, it keeps 12 clear of the strip under the map on both sides", () => {
    // Under 734 high the strip is 92 from the right: 1024 − 2 × (92 + 202 + 12) = 412.
    expect(pillSize("idle", 1024, 500)).toEqual({ w: 412, h: 40 });
    expect(pillSize("hover", 1024, 500)).toEqual({ w: 412, h: 40 });
    expect(pillSize("idle", 1100, 600)).toEqual({ w: 440, h: 40 });
    expect(pillSize("idle", 1440, 900)).toEqual({ w: 440, h: 40 });
    // 734 high or more, it is 24 from the right: 1024 − 2 × 238 = 548, so 440 fits.
    expect(pillSize("idle", 1024, 800)).toEqual({ w: 440, h: 40 });
    // Open, as bottom.css has drawn it since #296.
    expect(pillSize("edit", 1024, 500)).toEqual({ w: 412, h: 48 });
    expect(pillBox({ x: 0.5, y: 1 }, "idle", { vw: 1024, vh: 500 })).toMatchObject({
      left: 306,
      w: 412,
    });
  });

  it("at its bottom centre, inside the app however it grows", () => {
    expect(pillBox({ x: 0.5, y: 0.5 }, "idle", APP)).toEqual({
      left: 500,
      bottom: 450,
      w: 440,
      h: 40,
      high: false,
    });
    // Near an edge it stays 8 px inside the app at its new size; open, it grows leftwards.
    expect(pillBox({ x: 0.99, y: 0.95 }, "idle", APP).left).toBe(1440 - 440 - 8);
    expect(pillBox({ x: 0.99, y: 0.95 }, "hover", APP).left).toBe(1440 - 560 - 8);
    expect(pillBox({ x: 0.01, y: 0.95 }, "idle", APP).left).toBe(8);
    expect(pillBox({ x: 0.5, y: 0 }, "idle", APP).bottom).toBe(900 - 40 - 8);
    expect(pillBox({ x: 0.99, y: 0.95 }, "edit", APP)).toMatchObject({
      left: 1440 - 640 - 8,
      h: 48,
    });
    // At the very top it stays its height plus the margin below the app's top, its lists below it.
    expect(pillBox({ x: 0.5, y: 0 }, "edit", APP)).toMatchObject({
      bottom: 900 - 48 - 8,
      high: true,
    });
    expect(pillBox({ x: 0.5, y: 1 }, "idle", APP).bottom).toBe(8);
  });

  it("keeps a place as shares of the app, and reads only a well-formed one", () => {
    expect(placeAt(720, 450, APP)).toEqual({ x: 0.5, y: 0.5 });
    expect(placeAt(-50, 2000, APP)).toEqual({ x: 0, y: 1 });
    expect(placeOf({ x: 0.2, y: 0.3 })).toEqual({ x: 0.2, y: 0.3 });
    for (const bad of [
      undefined,
      null,
      {},
      { x: 2, y: 0.5 },
      { x: "1", y: 0 },
      { x: Number.NaN, y: 0 },
    ])
      expect(placeOf(bad)).toBeNull();
  });
});

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const off of cleanups.splice(0)) off();
  document.body.replaceChildren();
});

function setup() {
  const root = document.createElement("footer");
  document.body.append(root);
  const store = new Store(emptyState("en"));
  const ticker = new Ticker(new ManualClock());
  const settings = new Settings();
  const defined = new Map<string, CommandSpec>();
  const commands = {
    list: () => [],
    has: (id: string) => defined.has(id),
    define: (id: string, spec: CommandSpec) => {
      defined.set(id, spec);
      return () => defined.delete(id);
    },
    run: (id: string) => Promise.resolve(defined.get(id)?.run(undefined, {})),
  };
  const keymap = { bindings: () => [], onChange: () => () => {} };
  const ctx = {
    store,
    ticker,
    reduced: () => false,
    platform: "mac",
    keyOf: () => undefined,
    tr: (key: Parameters<typeof t>[1]) => t("en", key),
    runtime: { commands, settings, keymap, focusSurface: () => {}, followSurface: () => {} },
    bridge: { agents: { card: async () => ({}) } },
  } as unknown as ShellCtx;
  const attached = new Attachments();
  cleanups.push(mountComposer(root, ctx, attached), mountTalkChrome(root, ctx, attached), () =>
    ticker.dispose(),
  );
  const pill = root.querySelector<HTMLElement>(".talk-pill");
  if (!pill) throw new Error("no pill");
  return { root, pill, store, settings, commands };
}

function drag(target: Element, dx: number, dy: number) {
  const fire = (type: string, x: number, y: number) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        isPrimary: true,
        button: 0,
        clientX: x,
        clientY: y,
      }),
    );
  fire("pointerdown", 0, 0);
  fire("pointermove", dx / 2, dy / 2);
  fire("pointermove", dx, dy);
  fire("pointerup", dx, dy);
  target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

describe("dragging the pill", () => {
  it("folded, the pill moves where it is dropped, and the drop does not open it", () => {
    const { root, pill, store, settings } = setup();
    // jsdom's app is 1024 × 768 and lays nothing out: the pill starts at the origin.
    drag(root.querySelector(".talk-launch") as Element, 512, 384);
    expect(settings.get(PLACE)).toEqual({ x: 0.5, y: 0.5 });
    expect(pill.classList.contains("is-placed")).toBe(true);
    expect(pill.style.left).toBe(`${512 - 220}px`);
    expect(pill.style.bottom).toBe("384px");
    expect(store.get().composer.open).toBe(false);
  });

  it("open, only the grip moves it: pressing the text line types", () => {
    const { root, pill, settings } = setup();
    (root.querySelector(".talk-launch") as HTMLButtonElement).click();
    drag(root.querySelector(".composer-input") as Element, 300, 100);
    expect(settings.get(PLACE, null)).toBeNull();
    drag(root.querySelector(".talk-grip") as Element, 300, 100);
    expect(placeOf(settings.get(PLACE))).not.toBeNull();
    expect(pill.dataset.state).toBe("edit");
  });

  it("goes back to the bottom edge on a double-click on the grip and on desk.shell.talk-home", async () => {
    const { root, pill, settings, commands } = setup();
    settings.set(PLACE, { x: 0.2, y: 0.1 });
    expect(pill.classList.contains("is-high")).toBe(true);
    root.querySelector(".talk-grip")?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(settings.get(PLACE, null)).toBeNull();
    expect(pill.classList.contains("is-placed")).toBe(false);
    expect(pill.style.left).toBe("");
    settings.set(PLACE, { x: 0.8, y: 0.9 });
    expect(pill.classList.contains("is-placed")).toBe(true);
    await commands.run("desk.shell.talk-home");
    expect(pill.classList.contains("is-placed")).toBe(false);
  });
});
