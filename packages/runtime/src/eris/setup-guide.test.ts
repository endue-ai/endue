// The walk through the system's permissions after the first run (ADR 0813): she opens each one,
// waits for the system's yes, says what she can do now and goes on by herself; "next" skips, later
// stops, and a walk the system's "Quit & Reopen" cut goes on after the desk starts again.
import type { SystemAccessNeed, SystemAccessState, SystemNeed } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { answerOffer } from "./offer";
import {
  GUIDE,
  GUIDE_KEY,
  guidedQueue,
  mountSetupGuide,
  RESUME_MS,
  RING_EVERY_MS,
  SETTINGS_APP,
} from "./setup-guide";

const settle = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

function desk(
  states: Partial<Record<SystemNeed, SystemAccessState>>,
  kept: Record<string, unknown> = {},
  wait = 60_000,
  /** The calendar's events, where its source answers (ADR 0816). */
  events?: object[],
) {
  const access = { ...states };
  const storage = new Map<string, unknown>(Object.entries(kept));
  const said: string[] = [];
  const opened: SystemNeed[] = [];
  const defined = new Map<string, { run(args: unknown, from: { caller?: string }): unknown }>();
  let now = 1_000_000;
  const store = new Store(emptyState("en"));
  const ctx = {
    store,
    wall: () => now,
    eris: { say: (line: string) => said.push(line) },
    bridge: {
      storage: {
        get: async (key: string) => storage.get(key),
        set: async (key: string, value: unknown) => void storage.set(key, value),
      },
    },
    runtime: {
      commands: {
        define(id: string, spec: { run(args: unknown, from: { caller?: string }): unknown }) {
          defined.set(id, spec);
          return () => defined.delete(id);
        },
      },
    },
  } as unknown as ShellCtx;
  const shown: object[] = [];
  const rung: unknown[] = [];
  const call = vi.fn(async (method: string, params?: { need?: SystemNeed }) => {
    if (method === "system.access")
      return {
        needs: Object.entries(access).map(([need, state]) => ({
          need,
          state,
        })) as SystemAccessNeed[],
      };
    if (method === "system.accessOpen" && params?.need) {
      opened.push(params.need);
      return {};
    }
    if (method === "computer.ax.find") return { pid: 7, elements: [...shown] };
    if (events && method === "connector.list") return { connectors: [] };
    if (events && (method === "connector.connect" || method === "connector.sync")) return {};
    if (events && method === "perm.query") return { grants: [] };
    if (events && method === "perm.grant") return {};
    if (events && method === "data.query") return { items: events };
    if (method === "computer.point") {
      rung.push(params);
      return { seconds: 15 };
    }
    throw Error(`unexpected ${method}`);
  });
  const off = mountSetupGuide(ctx, { call } as never, {
    ready: Promise.resolve(),
    speak: () => null,
    poll: 5,
    wait,
  });
  const start = (from: { caller?: string } = {}) => defined.get(GUIDE)?.run(undefined, from);
  const tick = (ms: number) => {
    now += ms;
  };
  return { ctx, access, storage, said, opened, off, start, tick, shown, rung, call };
}

describe("which permissions the walk goes through", () => {
  it("is what her everyday work rests on, not yet allowed, in its order", () => {
    expect(
      guidedQueue([
        { need: "calendar", state: "notAsked" },
        { need: "microphone", state: "denied" },
        { need: "accessibility", state: "denied" },
        { need: "screenRecording", state: "granted" },
        { need: "camera", state: "denied" },
        { need: "reminders", state: "unsupported" },
      ]),
    ).toEqual(["accessibility", "calendar"]);
  });
});

describe("the walk", () => {
  it("opens each one, waits for the system's yes, and goes on by itself", async () => {
    const d = desk({ accessibility: "denied", calendar: "notAsked" });
    expect(await d.start()).toEqual({ walking: true, count: 2 });
    await settle();
    expect(d.said[0]).toMatch(/2 permissions/);
    expect(d.opened).toEqual(["accessibility"]);
    expect(d.storage.get(GUIDE_KEY)).toMatchObject({ queue: ["accessibility", "calendar"] });
    d.access.accessibility = "granted";
    await settle();
    expect(d.said).toContainEqual(expect.stringMatching(/^Accessibility is on\. Now I can /));
    expect(d.opened).toEqual(["accessibility", "calendar"]);
    d.access.calendar = "granted";
    await settle();
    expect(d.said.at(-1)).toMatch(/^That's the permissions done\./);
    expect(d.storage.get(GUIDE_KEY)).toBeNull();
    d.off();
  });

  it("skips one on “next” and stops on later", async () => {
    const d = desk({ accessibility: "denied", screenRecording: "denied", calendar: "denied" });
    await d.start();
    await settle();
    expect(await answerOffer(d.ctx, "next")).toBe("Skipping that one.");
    await settle();
    expect(d.opened).toEqual(["accessibility", "screenRecording"]);
    expect(await answerOffer(d.ctx, "later")).toMatch(/Eris setup/);
    await settle();
    expect(d.storage.get(GUIDE_KEY)).toBeNull();
    d.access.screenRecording = "granted";
    await settle();
    expect(d.opened).toEqual(["accessibility", "screenRecording"]);
    d.off();
  });

  it("leaves the walk when no answer comes in time", async () => {
    const d = desk({ accessibility: "denied" }, {}, 1_000);
    await d.start();
    await settle();
    d.tick(2_000);
    await settle();
    expect(d.said.at(-1)).toMatch(/Eris setup/);
    expect(d.storage.get(GUIDE_KEY)).toBeNull();
    d.off();
  });

  it("starts nothing where every one is allowed, and only for the desk and the person", async () => {
    const d = desk({ accessibility: "granted" });
    expect(await d.start()).toEqual({ walking: false });
    expect(() => d.start({ caller: "endue.mail" })).toThrow(/desk and the person/);
    expect(await d.start({ caller: "palette" })).toEqual({ walking: false });
    d.off();
  });
});

describe("a walk the system's Quit & Reopen cut", () => {
  it("goes on after the desk starts again, from what the restart allowed", async () => {
    const at = 1_000_000 - 60_000;
    const d = desk(
      { screenRecording: "granted", calendar: "notAsked" },
      { [GUIDE_KEY]: { queue: ["screenRecording", "calendar"], at } },
    );
    await settle();
    expect(d.said[0]).toMatch(/^Screen Recording is on\./);
    expect(d.opened).toEqual(["calendar"]);
    d.off();
  });

  it("is let go when it is old", async () => {
    const at = 1_000_000 - RESUME_MS - 1;
    const d = desk(
      { screenRecording: "denied" },
      { [GUIDE_KEY]: { queue: ["screenRecording"], at } },
    );
    await settle();
    expect(d.said).toEqual([]);
    expect(d.opened).toEqual([]);
    expect(d.storage.get(GUIDE_KEY)).toBeNull();
    d.off();
  });
});

describe("the desk's row in the system's settings (ADR 0815)", () => {
  const ROW = { x: 400, y: 300, width: 120, height: 20 };
  const SWITCH = { x: 700, y: 298, width: 38, height: 22 };

  it("is rung once she can read the page, the switch before its words, and again a while later", async () => {
    const d = desk({ accessibility: "granted", screenRecording: "denied" });
    await d.start();
    await settle();
    // The page is still loading: nothing found yet, nothing rung.
    expect(d.rung).toEqual([]);
    d.shown.push(
      {
        path: [0],
        role: "AXStaticText",
        title: "endue",
        frame: ROW,
        enabled: true,
        focused: false,
        actions: [],
      },
      {
        path: [1],
        role: "AXCheckBox",
        subrole: "AXSwitch",
        description: "endue",
        frame: SWITCH,
        enabled: true,
        focused: false,
        actions: [],
      },
    );
    await settle();
    expect(d.rung).toEqual([
      {
        frame: SWITCH,
        caption: "Turn this on",
        seconds: 15,
        scope: { permission: "computer:see", apps: [SETTINGS_APP] },
      },
    ]);
    expect(d.call).toHaveBeenCalledWith(
      "computer.ax.find",
      expect.objectContaining({ title: "endue", exact: true }),
    );
    await settle();
    expect(d.rung).toHaveLength(1);
    d.tick(RING_EVERY_MS);
    await settle();
    expect(d.rung).toHaveLength(2);
    d.off();
  });

  it("is not looked for before accessibility is on, nor under the system's own prompt", async () => {
    const first = desk({ accessibility: "denied", calendar: "denied" });
    await first.start();
    await settle();
    expect(first.call).not.toHaveBeenCalledWith("computer.ax.find", expect.anything());
    first.off();
    const prompt = desk({ accessibility: "granted", calendar: "notAsked" });
    await prompt.start();
    await settle();
    expect(prompt.call).not.toHaveBeenCalledWith("computer.ax.find", expect.anything());
    prompt.off();
  });
});

describe("the calendar, once on (ADR 0816)", () => {
  it("becomes the desk's source and she says tomorrow from it, before she goes on", async () => {
    const start = (hour: number) => new Date(1970, 0, 2, hour).toISOString();
    const events = [
      { id: "a", kind: "event", title: "Stand-up", start: start(9), end: start(10) },
      { id: "b", kind: "event", title: "Lunch", start: start(12), end: start(13) },
    ];
    const d = desk({ calendar: "notAsked", reminders: "notAsked" }, {}, 60_000, events);
    await d.start();
    await settle();
    d.access.calendar = "granted";
    await settle();
    const on = d.said.findIndex((line) => line.startsWith("Calendar is on"));
    expect(on).toBeGreaterThan(0);
    expect(d.said[on + 1]).toMatch(/^Tomorrow you have 2 events, starting with Stand-up at /);
    expect(d.said[on + 2]).toMatch(/Reminders/);
    expect(d.call).toHaveBeenCalledWith(
      "connector.connect",
      expect.objectContaining({ connector: "desk.calendar" }),
    );
    expect(d.call).toHaveBeenCalledWith(
      "perm.grant",
      expect.objectContaining({ caller: "desk", duration: "always" }),
    );
    d.off();
  });
});
