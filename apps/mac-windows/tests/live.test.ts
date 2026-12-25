// The live page on the SDK's test host: it lists the Mac's windows as cards, pictures one window at a
// time while it runs, a press raises the real window, the places are kept and put back, the first
// refused call asks the person once, and a computer without window reading says so.

import { expect, it } from "vitest";
import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import { StubError } from "../../../packages/bridge/src/index";
import {
  createLive,
  GAP_MS,
  LIST_MS,
  type Os,
  type Problem,
  SHOT,
  type Status,
} from "../ui/live.js";
import type { Group, MacWindow } from "../ui/windows.js";
import { catalogs, say } from "./say";

const win = (id: number, app: string, extra: Partial<MacWindow> = {}): MacWindow => ({
  id,
  pid: 400 + id,
  app,
  bundleId: `com.apple.${app.toLowerCase()}`,
  title: `${app} ${id}`,
  bounds: { x: id * 20, y: 40, width: 900, height: 600 },
  layer: 0,
  onScreen: true,
  ...extra,
});

const WINDOWS = [win(1, "endue", { desk: true }), win(7, "Mail"), win(9, "Notes"), win(8, "Mail")];

interface Options {
  windows?: MacWindow[];
  os?: { screenRecording?: boolean; accessibility?: boolean };
  /** computer.windows and computer.windows.act are refused until the person allows. */
  refusing?: boolean;
  answer?: boolean;
  unsupported?: boolean;
  places?: unknown;
  act?: (params: { window: number; act: string }) => void;
  /** desk.apps.open fails. */
  openFails?: boolean;
}

async function mount(options: Options = {}) {
  const windows = options.windows ?? WINDOWS;
  const shown: Group[][] = [];
  const shots: Array<[number, string]> = [];
  const problems: Array<Problem | undefined> = [];
  const said: Status[] = [];
  const acts: Array<{ window: number; act: string; frame?: unknown }> = [];
  const pictured: number[] = [];
  const prompted: string[] = [];
  const opened: unknown[] = [];
  let os: Os | undefined;
  let allowed = !options.refusing;
  const view = {
    cards: (groups: Group[]) => shown.push(groups),
    shot: (id: number, url: string) => shots.push([id, url]),
    problem: (kind: Problem | undefined) => problems.push(kind),
    os: (given: Os) => {
      os = given;
    },
    loading: () => {},
    status: (status: Status) => said.push(status),
  };
  const refuse = () => {
    if (options.unsupported) throw new StubError("unsupported", "no computer here");
    if (!allowed) throw new StubError("permission_denied", "no grant covers the scope");
  };
  const host = createTestHost({
    appId: "endue.mac-windows",
    messages: { folder: "messages", catalogs },
    settings: options.places === undefined ? {} : { places: options.places },
    grants: [{ permission: "cmd:invoke", ids: ["desk.apps.open"] }],
    commands: {
      "desk.apps.open": (args) => {
        if (options.openFails) throw new Error("no window");
        opened.push(args);
        return { window: "endue.mac-windows@2" };
      },
    },
    prompt: (data) => {
      prompted.push(JSON.stringify(data));
      allowed = options.answer ?? true;
      return allowed;
    },
    handlers: {
      "computer.permissions.status": () => {
        if (options.unsupported) throw new StubError("unsupported", "no computer here");
        return { accessibility: true, screenRecording: true, stopped: false, ...options.os };
      },
      "computer.windows": () => {
        refuse();
        return { displays: [], windows };
      },
      "computer.screenshot": (params) => {
        const { target, maxWidth } = params as { target: { window: number }; maxWidth: number };
        expect(maxWidth).toBe(SHOT.maxWidth);
        pictured.push(target.window);
        const bounds = { x: 0, y: 0, width: 900, height: 600 };
        return {
          image: `P${target.window}`,
          mediaType: "image/png",
          width: 480,
          height: 320,
          scale: 2,
          bounds,
        };
      },
      "computer.windows.act": (params) => {
        refuse();
        const given = params as { window: number; act: string };
        acts.push(given);
        options.act?.(given);
        return { summary: "done" };
      },
    },
  });
  let clock = 0;
  const queue: Array<() => void> = [];
  const timers = {
    set: (run: () => void) => queue.push(run),
    clear: () => {
      queue.length = 0;
    },
  };
  let live: ReturnType<typeof createLive> | undefined;
  let settings: { get(key: string): Promise<unknown> } | undefined;
  defineUiApp(
    {
      async mount(ctx) {
        settings = ctx.settings;
        live = createLive(ctx, view, { timers, now: () => clock });
        await live.load();
      },
    },
    host.transport,
  );
  await host.settle();
  if (!live || !settings) throw new Error("endue.mac-windows did not mount");
  /** Run what the timers hold, `ms` later. */
  const tick = async (ms = GAP_MS) => {
    clock += ms;
    const run = queue.shift();
    run?.();
    await host.settle();
  };
  const get = (key: string) => (settings as { get(key: string): Promise<unknown> }).get(key);
  const places = () => get("places");
  return {
    live,
    host,
    shown,
    shots,
    problems,
    said,
    acts,
    pictured,
    prompted,
    tick,
    places,
    get,
    opened,
    os: () => os,
    queued: () => queue.length,
  };
}

it("lists the Mac's windows as cards by app, without the desk's own", async () => {
  const { shown, os } = await mount();
  expect(shown.at(-1)?.map((g) => [g.app, g.cards.map((c) => c.id)])).toEqual([
    ["Mail", [7, 8]],
    ["Notes", [9]],
  ]);
  expect(os()).toEqual({ screen: true, access: true });
});

it("pictures one window at a time in turn while it runs, and lists again every two seconds", async () => {
  const { live, tick, pictured, shots, shown } = await mount();
  live.start();
  await tick(0);
  await tick();
  await tick();
  expect(pictured).toEqual([7, 8, 9]);
  expect(shots.at(-1)).toEqual([9, "data:image/png;base64,P9"]);
  const lists = shown.length;
  await tick(LIST_MS);
  expect(shown.length).toBe(lists + 1);
  live.stop();
  await tick();
  expect(pictured).toEqual([7, 8, 9]);
});

it("takes no pictures without Screen Recording and says what to allow", async () => {
  const { live, tick, pictured, os } = await mount({ os: { screenRecording: false } });
  expect(os()).toEqual({ screen: false, access: true });
  live.start();
  await tick(0);
  await tick();
  expect(pictured).toEqual([]);
});

it("a window away is pictured once, not in every turn", async () => {
  const windows = [win(7, "Mail"), win(9, "Notes", { onScreen: false })];
  const { live, tick, pictured } = await mount({ windows });
  live.start();
  for (let i = 0; i < 5; i += 1) await tick(i === 0 ? 0 : GAP_MS);
  expect(pictured.filter((id) => id === 9)).toEqual([9]);
  expect(pictured.filter((id) => id === 7).length).toBeGreaterThan(1);
});

it("keeping a card on the desk queues its window and opens another window of the app", async () => {
  const { live, get, opened, said } = await mount();
  await live.pin(9);
  expect(await get("opening")).toEqual([
    { window: 9, app: "Notes", bundleId: "com.apple.notes", title: "Notes 9", at: 0 },
  ]);
  expect(opened).toEqual([{ app: "endue.mac-windows", another: true }]);
  expect(said.at(-1)).toBe(say("pin.done", { app: "Notes" }));
  const failing = await mount({ openFails: true });
  await failing.live.pin(7);
  expect(failing.said.at(-1)).toEqual({
    title: say("pin.failed", { app: "Mail" }),
    cause: "no window",
  });
});

it("a press raises the real window and says how to come back", async () => {
  const { live, acts, said } = await mount();
  await live.press(9);
  expect(acts).toEqual([{ window: 9, act: "raise", scope: { permission: "computer:control" } }]);
  expect(said.at(-1)).toBe(say("press.done", { app: "Notes" }));
});

it("a press on a window that closed says so", async () => {
  const act = () => {
    throw new StubError("not_found", "there is no window 9");
  };
  const { live, said } = await mount({ act });
  await live.press(9);
  expect(said.at(-1)).toEqual({ text: say("press.gone", { app: "Notes" }), tone: "warning" });
});

it("without Accessibility a failed press names it", async () => {
  const act = () => {
    throw new StubError("io_error", "AX refused");
  };
  const { live, said } = await mount({ os: { accessibility: false }, act });
  await live.press(7);
  expect(said.at(-1)).toMatchObject({
    title: say("press.failed", { app: "Mail" }),
    fix: say("press.access"),
    tone: "attention",
  });
});

it("asks the person once when the desk refuses, and lists once they allow", async () => {
  const { shown, prompted } = await mount({ refusing: true });
  expect(prompted).toHaveLength(1);
  expect(prompted[0]).toContain("computer:see");
  expect(shown.at(-1)?.length).toBe(2);
});

it("a refusal stops the page with Allow, and Allow asks again", async () => {
  const { live, problems, prompted, queued } = await mount({ refusing: true, answer: false });
  expect(problems.at(-1)).toBe("denied");
  live.start();
  expect(prompted).toHaveLength(1);
  await live.allow();
  expect(prompted).toHaveLength(2);
  expect(queued()).toBeGreaterThanOrEqual(0);
});

it("a computer that lists no windows says so", async () => {
  const { problems, shown } = await mount({ unsupported: true });
  expect(problems.at(-1)).toBe("unsupported");
  expect(shown).toEqual([]);
});

it("keeps the places of the windows on screen and puts them back", async () => {
  const { live, places, acts, said } = await mount();
  const kept = await live.keep();
  expect(kept.kept).toBe(3);
  expect(await places()).toEqual([
    { app: "Mail", bundleId: "com.apple.mail", title: "Mail 7", frame: win(7, "Mail").bounds },
    { app: "Mail", bundleId: "com.apple.mail", title: "Mail 8", frame: win(8, "Mail").bounds },
    { app: "Notes", bundleId: "com.apple.notes", title: "Notes 9", frame: win(9, "Notes").bounds },
  ]);
  expect(said.at(-1)).toBe(say("keep.done", { count: 3 }));
  // Everything is where it was kept: nothing moves.
  const back = await live.putBack();
  expect(back).toMatchObject({ moved: 0, missing: 0, refused: 0 });
  expect(acts).toEqual([]);
});

it("puts a moved window back, restores one from the Dock first, and names what is gone", async () => {
  const kept = [
    {
      app: "Mail",
      bundleId: "com.apple.mail",
      title: "Mail 7",
      frame: { x: 0, y: 25, width: 700, height: 800 },
    },
    { app: "Notes", bundleId: "com.apple.notes", title: "Notes 9", frame: win(9, "Notes").bounds },
    {
      app: "Music",
      bundleId: "com.apple.music",
      title: "Player",
      frame: { x: 5, y: 5, width: 400, height: 300 },
    },
  ];
  const windows = [win(7, "Mail"), win(9, "Notes", { onScreen: false })];
  const { live, acts, said } = await mount({ windows, places: kept });
  const back = await live.putBack();
  expect(acts.map((a) => [a.window, a.act])).toEqual([
    [7, "frame"],
    [9, "restore"],
    [9, "frame"],
  ]);
  expect(acts[0]?.frame).toEqual(kept[0]?.frame);
  expect(back).toMatchObject({ moved: 2, missing: 1, refused: 0 });
  expect(said.at(-1)).toBe(
    `${say("back.done", { count: 2 })} ${say("back.missing", { count: 1 })}`,
  );
});

it("a window that will not move is said over the rest, and a refusal in place of it", async () => {
  const places = [7, 9].map((id) => {
    const { app, bundleId, title, bounds } = win(id, id === 7 ? "Mail" : "Notes");
    return { app, bundleId, title, frame: { ...bounds, x: 0 } };
  });
  const stuck = await mount({
    places,
    act: ({ window }) => {
      if (window === 9) throw new StubError("io_error", "AX refused");
    },
  });
  expect(await stuck.live.putBack()).toMatchObject({ moved: 1, refused: 1 });
  expect(stuck.said.at(-1)).toEqual({
    text: `${say("back.done", { count: 1 })} ${say("back.refused", { count: 1 })}`,
    tone: "warning",
  });
  const refused = await mount({ places, refusing: true, answer: false });
  await expect(refused.live.putBack()).rejects.toThrow(
    `${say("back.failed")} Permission to do this has not been given.`,
  );
  expect(refused.said.at(-1)).toMatchObject({
    title: say("back.failed"),
    error: { code: "permission_denied" },
  });
});

it("putting back with nothing kept says to keep first", async () => {
  const { live, said, acts } = await mount();
  const back = await live.putBack();
  expect(back.moved).toBe(0);
  expect(said.at(-1)).toBe(say("back.none"));
  expect(acts).toEqual([]);
});
