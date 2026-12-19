// A picture window on the SDK's test host: it takes the queued window and the Mac window's size, keeps
// its picture live, and a press puts the real window where the picture is drawn, at its size, after
// the desk brought the picture into sight; a window that moved apps or closed is followed or said.
import { expect, it } from "vitest";
import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import { StubError } from "../../../packages/bridge/src/index";
import { GAP_MS, LIST_MS } from "../ui/live.js";
import { claimFor, createPicture, type PictureView } from "../ui/picture.js";
import type { Picture } from "../ui/pictures.js";
import { toScreen, windowSize } from "../ui/screen.js";
import type { MacWindow } from "../ui/windows.js";
import { catalogs, say } from "./say";

const win = (id: number, app: string, extra: Partial<MacWindow> = {}): MacWindow => ({
  id,
  pid: 400 + id,
  app,
  bundleId: `com.apple.${app.toLowerCase()}`,
  title: `${app} ${id}`,
  bounds: { x: 200, y: 100, width: 900, height: 600 },
  layer: 0,
  onScreen: true,
  ...extra,
});
const DESK = win(1, "endue", { desk: true, bounds: { x: 0, y: 25, width: 1440, height: 875 } });
const PAGE = { w: 1440, h: 875 };
/** Where the desk says this window's page is drawn. */
const BODY = { x: 300, y: 200, w: 600, h: 400, page: PAGE, zoom: 1 };
const KEY = "endue.mac-windows@2";
const NOTES = { window: 9, app: "Notes", bundleId: "com.apple.notes", title: "Notes 9" };

interface Options {
  windows?: MacWindow[];
  instance?: string;
  settings?: Record<string, unknown>;
  /** computer.windows.act refuses this act with this code. */
  refuseAct?: { act: string; code: "unsupported" | "not_found" };
  bodyFails?: string;
}

async function mount(options: Options = {}) {
  let windows = options.windows ?? [DESK, win(9, "Notes"), win(7, "Mail")];
  const ran: Array<[string, unknown]> = [];
  const acts: Array<{ window: number; act: string; frame?: unknown }> = [];
  const pictured: Array<{ window: number; maxWidth: number; maxHeight: number }> = [];
  const said: Array<{ text: string; failed: boolean }> = [];
  const shown: Array<[Picture, MacWindow | undefined]> = [];
  const gone: boolean[] = [];
  const view: PictureView = {
    show: (picture, window) => shown.push([picture, window]),
    shot: () => {},
    gone: (on) => gone.push(on),
    status: (text, failed = false) => said.push({ text, failed }),
    box: () => ({ x: 0, y: 0, w: 600, h: 360, natural: { w: 1200, h: 720 } }),
    strip: () => 40,
  };
  const host = createTestHost({
    appId: "endue.mac-windows",
    instance: options.instance ?? KEY,
    messages: { folder: "messages", catalogs },
    settings: options.settings ?? { opening: [{ ...NOTES, at: 500 }] },
    grants: [{ permission: "cmd:invoke", ids: ["desk.*"] }],
    commands: {
      "desk.windows.body": (args) => {
        ran.push(["body", args]);
        if (options.bodyFails) throw new Error(options.bodyFails);
        return BODY;
      },
      "desk.windows.resize": (args) => {
        ran.push(["resize", args]);
        return {};
      },
    },
    handlers: {
      "computer.windows": () => ({ displays: [], windows }),
      "computer.screenshot": (params) => {
        const { target, maxWidth, maxHeight } = params as {
          target: { window: number };
          maxWidth: number;
          maxHeight: number;
        };
        pictured.push({ window: target.window, maxWidth, maxHeight });
        const bounds = { x: 0, y: 0, width: 900, height: 600 };
        return { image: "P", mediaType: "image/png", width: 1200, height: 800, scale: 2, bounds };
      },
      "computer.windows.act": (params) => {
        const given = params as { window: number; act: string; frame?: unknown };
        if (options.refuseAct?.act === given.act)
          throw new StubError(options.refuseAct.code, "refused by the test");
        const { scope: _scope, ...act } = given as typeof given & { scope?: unknown };
        acts.push(act);
        return { summary: "done" };
      },
    },
  });
  let clock = 1000;
  const queue: Array<() => void> = [];
  const timers = {
    set: (run: () => void) => queue.push(run),
    clear: () => {
      queue.length = 0;
    },
  };
  let picture: ReturnType<typeof createPicture> | undefined;
  let claimed: { picture?: Picture; took: boolean } | undefined;
  let settings: { get(key: string): Promise<unknown> } | undefined;
  defineUiApp(
    {
      async mount(ctx) {
        settings = ctx.settings;
        claimed = await claimFor(ctx, clock);
        if (!claimed.picture) return;
        const inner = () => ({ w: 600, h: 400, ratio: 2 });
        picture = createPicture(ctx, view, claimed.picture, { timers, now: () => clock, inner });
        await picture.load(claimed.took);
      },
    },
    host.transport,
  );
  await host.settle();
  const tick = async (ms = GAP_MS) => {
    clock += ms;
    queue.shift()?.();
    await host.settle();
  };
  const get = (key: string) => (settings as { get(key: string): Promise<unknown> }).get(key);
  return {
    picture,
    claimed,
    host,
    ran,
    acts,
    pictured,
    said,
    shown,
    gone,
    tick,
    get,
    setWindows: (next: MacWindow[]) => {
      windows = next;
    },
  };
}

it("a new window takes the queued Mac window and opens at its size", async () => {
  const { claimed, ran, get, shown } = await mount();
  expect(claimed).toEqual({ picture: NOTES, took: true });
  expect(await get("pictures")).toEqual({ [KEY]: NOTES });
  expect(await get("opening")).toEqual([]);
  expect(shown.at(-1)?.[1]?.id).toBe(9);
  const size = windowSize(win(9, "Notes").bounds, PAGE, DESK, 40);
  expect(ran).toEqual([
    ["body", { window: KEY }],
    ["resize", { window: KEY, ...size }],
  ]);
});

it("a window that comes back shows its own picture and keeps its size", async () => {
  const { claimed, ran } = await mount({ settings: { pictures: { [KEY]: NOTES } } });
  expect(claimed).toEqual({ picture: NOTES, took: false });
  expect(ran).toEqual([]);
});

it("the first window, and a window with nothing to show, is the cards page", async () => {
  const first = await mount({ instance: "endue.mac-windows" });
  expect(first.claimed).toEqual({ took: false });
  expect(first.picture).toBeUndefined();
  const none = await mount({ settings: {} });
  expect(none.claimed).toEqual({ took: false });
});

it("keeps the picture live at the page's own pixels while it runs", async () => {
  const { picture, tick, pictured } = await mount();
  picture?.start();
  await tick(0);
  await tick();
  expect(pictured).toEqual([
    { window: 9, maxWidth: 1200, maxHeight: 800 },
    { window: 9, maxWidth: 1200, maxHeight: 800 },
  ]);
  picture?.stop();
  await tick();
  expect(pictured).toHaveLength(2);
});

it("a press brings the picture into sight, then puts the real window there at its size", async () => {
  const { picture, ran, acts, said } = await mount();
  ran.length = 0;
  await picture?.lift();
  expect(ran).toEqual([["body", { window: KEY, sight: true }]]);
  const frame = toScreen({ x: 300, y: 200, w: 600, h: 360, page: PAGE }, DESK);
  expect(frame).toEqual({ x: 300, y: 225, width: 600, height: 360 });
  expect(acts).toEqual([
    { window: 9, act: "frame", frame },
    { window: 9, act: "raise" },
  ]);
  expect(said.at(-1)).toEqual({ text: say("lift.done", { app: "Notes" }), failed: false });
});

it("a window in the Dock comes out first", async () => {
  const windows = [DESK, win(9, "Notes", { onScreen: false })];
  const { picture, acts } = await mount({ windows });
  await picture?.lift();
  expect(acts.map((a) => a.act)).toEqual(["restore", "frame", "raise"]);
});

it("a window that keeps its size still comes in front, and says so", async () => {
  const { picture, acts, said } = await mount({
    refuseAct: { act: "frame", code: "unsupported" },
  });
  await picture?.lift();
  expect(acts.map((a) => a.act)).toEqual(["raise"]);
  expect(said.at(-1)).toEqual({ text: say("lift.unsized", { app: "Notes" }), failed: false });
});

it("a window the desk can't place says why and lifts nothing", async () => {
  const { picture, acts, said } = await mount({ bodyFails: "That window is out" });
  await picture?.lift();
  expect(acts).toEqual([]);
  expect(said.at(-1)?.failed).toBe(true);
});

it("follows the window to its new id once its app restarted, and keeps that", async () => {
  const { picture, tick, setWindows, get } = await mount();
  setWindows([DESK, win(19, "Notes", { title: "Notes 9" })]);
  picture?.start();
  await tick(LIST_MS);
  expect(picture?.picture().window).toBe(19);
  expect(await get("pictures")).toEqual({ [KEY]: { ...NOTES, window: 19 } });
});

it("a closed window is said, and a press lifts nothing", async () => {
  const { picture, tick, setWindows, gone, acts, said } = await mount();
  setWindows([DESK, win(7, "Mail"), win(8, "Mail")]);
  picture?.start();
  await tick(LIST_MS);
  expect(gone.at(-1)).toBe(true);
  await picture?.lift();
  expect(acts).toEqual([]);
  expect(said.at(-1)).toEqual({ text: say("lift.gone", { app: "Notes" }), failed: true });
});
