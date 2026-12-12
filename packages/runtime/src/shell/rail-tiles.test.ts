import type { A2ATask, LocalAgentRun, SystemState } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { GROUP_STARTS, leftOf, type RailFacts, type Tile, tilesOf } from "./rail-tiles";

const MINUTE = 60_000;
/** 12 December 2026, 16:40 in the zone the tests run in. */
const NOW = new Date(2026, 11, 12, 16, 40).getTime();
const tr = (key: string, vars?: Record<string, unknown>) =>
  vars ? `${key} ${JSON.stringify(vars)}` : key;
const SYSTEM: SystemState = {
  volume: 60,
  muted: false,
  appearance: "dark",
  power: { battery: true, charge: 82, charging: false, minutesLeft: 250 },
  wifi: { on: true, network: "Home" },
};
const facts = (more: Partial<RailFacts> = {}): RailFacts => ({
  now: NOW,
  dnd: false,
  timers: [],
  tasks: [],
  runs: [],
  captures: [],
  listening: false,
  ...more,
});
const task = (status: A2ATask["status"], progress?: number): A2ATask => ({
  id: `a2a_${status}_${progress}`,
  sourceAgentId: "eris",
  targetAgentId: "writer",
  status,
  depth: 1,
  maxDepth: 3,
  messageCount: 1,
  insertedAt: "2026-12-12T07:00:00Z",
  updatedAt: "2026-12-12T07:00:00Z",
  ...(progress === undefined ? {} : { progress }),
});
const run = { runId: "r1", agent: "claude", state: "running" } as LocalAgentRun;
const tiles = (more: Partial<RailFacts> = {}, micSaid = "") =>
  tilesOf(facts(more), "en", tr as never, micSaid);
const tile = (id: Tile["id"], more: Partial<RailFacts> = {}, micSaid = "") =>
  tiles(more, micSaid).find((t) => t.id === id);

describe("the rail's tiles (ADR 0710)", () => {
  it("shows the clock and listening on a desk that knows nothing else", () => {
    expect(tiles().map((t) => t.id)).toEqual(["clock", "listen"]);
  });

  it("orders every tile and starts a group at the notifications and at Arrange", () => {
    const all = tiles({
      unread: 0,
      system: SYSTEM,
      timers: [{ id: "t1", label: "Tea", at: NOW + MINUTE, length: 5 * MINUTE }],
      tasks: [task("working")],
    });
    expect(all.map((t) => t.id)).toEqual([
      "clock",
      "timer",
      "progress",
      "notify",
      "sound",
      "power",
      "listen",
    ]);
    expect(GROUP_STARTS).toEqual(["notify", "arrange"]);
  });
});

describe("the clock", () => {
  it("says the time and the day while the calendar is unread", () => {
    expect(tile("clock")).toMatchObject({ value: "16:40", word: "Sat" });
    expect(tile("clock")?.label).toMatch(/^tileClockDate /);
    expect(tile("clock")?.tone).toBeUndefined();
  });

  it("says nothing else is on today once it has read an empty calendar", () => {
    expect(tile("clock", { next: null })?.label).toMatch(/^tileClockFree /);
  });

  it("counts down to the next event within the hour and warns ten minutes before", () => {
    const next = (minutes: number) => ({
      next: { title: "Design review", start: NOW + minutes * MINUTE, end: NOW + 90 * MINUTE },
    });
    expect(tile("clock", next(30))).toMatchObject({ word: 'tileSoon {"n":30}' });
    expect(tile("clock", next(30))?.tone).toBeUndefined();
    expect(tile("clock", next(8))).toMatchObject({ word: 'tileSoon {"n":8}', tone: "warning" });
    expect(tile("clock", next(8))?.label).toBe(
      'tileClockNext {"time":"16:40","title":"Design review","at":"16:48"}',
    );
    // Further than an hour: its start time.
    expect(tile("clock", next(80))?.word).toBe("18:00");
  });

  it("says now while an event is on", () => {
    const on = { next: { title: "Standup", start: NOW - 5 * MINUTE, end: NOW + 10 * MINUTE } };
    expect(tile("clock", on)).toMatchObject({ word: "tileNow" });
    expect(tile("clock", on)?.label).toBe(
      'tileClockNow {"time":"16:40","title":"Standup","end":"16:50"}',
    );
  });
});

describe("a timer", () => {
  it("is there only while one runs, with its time left as its border", () => {
    expect(tile("timer")).toBeUndefined();
    const t = tile("timer", {
      timers: [{ id: "t1", label: "Tea", at: NOW + 150_000, length: 300_000 }],
    });
    expect(t).toMatchObject({ value: "2:30", word: "tileTimer", amount: 0.5 });
    expect(t?.tone).toBeUndefined();
    expect(t?.label).toBe('tileTimerLeft {"label":"Tea","left":"2:30"}');
  });

  it("shows the soonest of several and warns in its last minute", () => {
    const t = tile("timer", {
      timers: [
        { id: "t1", label: "Pasta", at: NOW + 9 * MINUTE, length: 10 * MINUTE },
        { id: "t2", label: "Tea", at: NOW + 45_000, length: 3 * MINUTE },
      ],
    });
    expect(t).toMatchObject({ value: "0:45", word: 'tileTimers {"n":2}', tone: "warning" });
  });

  it("reads a long one in hours", () => {
    expect(leftOf(65_000)).toBe("1:05");
    expect(leftOf(3_900_000)).toBe("1h05");
    expect(leftOf(-5)).toBe("0:00");
  });
});

describe("the work in progress", () => {
  it("is there only while something works", () => {
    expect(tile("progress")).toBeUndefined();
  });

  it("shows one task's percent and draws it", () => {
    expect(tile("progress", { tasks: [task("working", 0.68)] })).toMatchObject({
      value: "68%",
      word: "tileWorking",
      amount: 0.68,
    });
  });

  it("counts several tasks and runs, and warns while one waits for the person", () => {
    const t = tile("progress", { tasks: [task("working"), task("input_required")], runs: [run] });
    expect(t).toMatchObject({ value: "3", word: "tileNeedsYou", tone: "warning" });
    expect(t?.label).toBe('tasks {"r":2,"w":1}');
  });
});

describe("the notifications", () => {
  it("are there only where the desk has the centre", () => {
    expect(tile("notify")).toBeUndefined();
  });

  it("show the bell for none, the count for some, and the moon under do not disturb", () => {
    expect(tile("notify", { unread: 0 })).toMatchObject({ glyph: "bell", word: "tileAlerts" });
    expect(tile("notify", { unread: 3 })).toMatchObject({ value: "3" });
    expect(tile("notify", { unread: 3 })?.glyph).toBeUndefined();
    expect(tile("notify", { unread: 150 })?.value).toBe("99+");
    expect(tile("notify", { unread: 0, dnd: true })).toMatchObject({
      glyph: "moon",
      word: "tileQuiet",
      label: 'tileNotifyQuiet {"n":0}',
    });
  });
});

describe("the sound", () => {
  it("shows the volume and draws it", () => {
    expect(tile("sound", { system: SYSTEM })).toMatchObject({
      value: "60",
      word: "tileSound",
      amount: 0.6,
    });
  });

  it("shows the muted speaker", () => {
    expect(tile("sound", { system: { ...SYSTEM, muted: true } })).toMatchObject({
      glyph: "volume-off",
      word: "tileMuted",
      amount: 0,
    });
  });
});

describe("the battery and Wi-Fi", () => {
  const power = (p: Partial<SystemState["power"]>, more: Partial<SystemState> = {}) =>
    tile("power", { system: { ...SYSTEM, ...more, power: { ...SYSTEM.power, ...p } } });

  it("shows the charge and draws it, with the time left and the network in its name", () => {
    expect(power({})).toMatchObject({ value: "82%", word: "tileBattery", amount: 0.82 });
    expect(power({})?.tone).toBeUndefined();
    expect(power({})?.label).toBe(
      'tileBatteryAt {"n":82} · tileBatteryLeft {"h":4,"m":10} · tileOnWifi {"name":"Home"}',
    );
  });

  it("warns at a fifth and turns red at a tenth, not while it charges", () => {
    expect(power({ charge: 18 })?.tone).toBe("warning");
    expect(power({ charge: 8 })?.tone).toBe("danger");
    expect(power({ charge: 8, charging: true })).toMatchObject({ word: "tilePlugged" });
    expect(power({ charge: 8, charging: true })?.tone).toBeUndefined();
  });

  it("warns when Wi-Fi is off or joined to nothing", () => {
    expect(power({}, { wifi: { on: false } })).toMatchObject({
      word: "tileNoWifi",
      tone: "warning",
    });
    expect(power({}, { wifi: { on: true } })?.label).toContain("tileWifiNone");
  });

  it("shows Wi-Fi alone on a computer without a battery", () => {
    const desktop = { ...SYSTEM, power: { battery: false } };
    expect(tile("power", { system: desktop })).toMatchObject({ glyph: "wifi", word: "tileWifi" });
    expect(tile("power", { system: { ...desktop, wifi: { on: false } } })).toMatchObject({
      glyph: "wifi-off",
      tone: "warning",
    });
    expect(tile("power", { system: { ...desktop, wifi: undefined } })).toBeUndefined();
  });
});

describe("listening", () => {
  it("is off, then Eris's star while she listens", () => {
    expect(tile("listen")).toMatchObject({ glyph: "mic", word: "tileListen", on: false });
    expect(tile("listen", { listening: true })).toMatchObject({
      word: "tileListening",
      label: "listenOn",
      tone: "star",
      on: true,
    });
  });

  it("turns red with who listens while another app holds the microphone", () => {
    const captures = [{ captureId: "c1", caller: "example.notes" }];
    expect(tile("listen", { captures }, "mic · example.notes")).toMatchObject({
      word: "tileMicOn",
      label: "mic · example.notes",
      tone: "danger",
      on: true,
    });
  });
});
