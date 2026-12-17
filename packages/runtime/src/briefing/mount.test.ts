// @vitest-environment jsdom
// Eris gives the morning briefing and the evening wrap-up when the moment allows (ADR 0626, #1274).
import type { AttentionState } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Attention } from "../attention/state";
import type { CommandSpec } from "../commands";
import { dayOf } from "../eris/manner";
import { GREETED_KEY } from "../eris/speak-up";
import { baseMode } from "../modes/profiles";
import type { ModeEris } from "../modes/types";
import { mountPhoneTell } from "../phone/tell";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { mountBriefing } from "./mount";
import { BRIEFING_KEY } from "./settings";

const at = (hour: number, minute = 0, day = 14) => new Date(2026, 11, day, hour, minute).getTime();
const SOURCE = { connector: "desk.calendar", instance: "default" };
const STANDUP = {
  id: "e-1",
  source: SOURCE,
  kind: "event",
  title: "Stand-up",
  updatedAt: new Date(at(0)).toISOString(),
  start: new Date(at(10)).toISOString(),
  end: new Date(at(10, 15)).toISOString(),
};

const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  document.body.replaceChildren();
});

function desk(
  options: {
    now?: number;
    settings?: Record<string, unknown>;
    stored?: Record<string, unknown>;
    locked?: boolean;
    room?: AttentionState;
    /** The person's answers to Eris's questions wait until `answer` is called. */
    unanswered?: boolean;
  } = {},
) {
  const store = new Store(emptyState("en"));
  const eris: ModeEris = {
    scope: { folders: [], calendar: false, mail: false, mic: "off" },
    manner: { interrupt: "attention-only", voice: true, greeting: "Good morning." },
  };
  store.set({ modes: [baseMode({ eris })], modeId: "base" });
  let wall = options.now ?? at(7, 5);
  const values = new Map(Object.entries(options.settings ?? {}));
  const changes = new Set<(keys: string[]) => void>();
  const kept = new Map<string, unknown>(Object.entries(options.stored ?? {}));
  const commands = new Map<string, CommandSpec>();
  const locks = new Set<(locked: boolean) => void>();
  const looks: (() => void)[] = [];
  const said: string[] = [];
  const root = document.createElement("div");
  document.body.append(root);
  const attention = new Attention();
  if (options.room) attention.take(options.room);
  const ctx = {
    attention,
    store,
    wall: () => wall,
    eris: { say: (text: string) => said.push(text), setState: () => {} },
    bridge: {
      storage: {
        get: async (key: string) => kept.get(key),
        set: async (key: string, value: unknown) => void kept.set(key, value),
      },
      screen: {
        locked: (listener: (locked: boolean) => void) => {
          locks.add(listener);
          listener(options.locked ?? false);
          return () => locks.delete(listener);
        },
      },
    },
    runtime: {
      settings: {
        get: (key: string, fallback?: unknown) => (values.has(key) ? values.get(key) : fallback),
        onChange: (listener: (keys: string[]) => void) => {
          changes.add(listener);
          return () => changes.delete(listener);
        },
      },
      commands: {
        define: (id: string, spec: CommandSpec) => {
          commands.set(id, spec);
          return () => commands.delete(id);
        },
        has: (id: string) => commands.has(id),
        run: async (id: string, args?: unknown) =>
          commands.get(id)?.run(args ?? {}, undefined as never),
      },
    },
  } as unknown as ShellCtx;
  const answers: (() => void)[] = [];
  const asked = () =>
    new Promise<{ granted: boolean }>((resolve) => answers.push(() => resolve({ granted: true })));
  const core = {
    call: vi.fn(async (method: string, params: { query?: { kinds?: string[] } }) => {
      if (method === "perm.request") return options.unanswered ? asked() : { granted: true };
      if (method === "data.query")
        return { items: params.query?.kinds?.[0] === "event" ? [STANDUP] : [] };
      if (method === "routines.list") return { routines: [], held: [] };
      if (method === "routines.runs") return { runs: [] };
      throw new Error(`${method} is not here`);
    }),
  };
  const aloud = vi.fn((_text: string, _lang: string) => null);
  const every = (_ms: number, look: () => void) => {
    looks.push(look);
    return () => {};
  };
  const waits = { asked: 30, due: 30 };
  const briefing = mountBriefing(ctx, core as never, {
    root,
    doc: document,
    speak: aloud,
    every,
    ...(options.unanswered ? { waits } : {}),
  });
  offs.push(briefing.dispose);
  const settle = async () => {
    for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return {
    store,
    attention,
    root,
    said,
    aloud,
    kept,
    core,
    commands,
    briefing,
    settle,
    card: () => root.querySelector<HTMLElement>(".eris-briefing"),
    answer: () => {
      for (const answer of answers.splice(0)) answer();
    },
    tick: () => {
      for (const look of looks) look();
    },
    later: (ms: number) => {
      wall += ms;
    },
    set: (key: string, value: unknown) => {
      values.set(key, value);
      for (const listener of changes) listener([key]);
    },
    lock: (locked: boolean) => {
      for (const listener of locks) listener(locked);
    },
  };
}

describe("Eris's briefing", () => {
  it("at the first show after the morning time she gives the briefing once, with its card", async () => {
    const d = desk();
    expect(d.briefing.due()).toBe(true);
    await d.settle();
    expect(d.said).toHaveLength(1);
    expect(d.said[0]?.startsWith("Good morning.")).toBe(true);
    expect(d.said[0]).toContain("Stand-up");
    expect(d.aloud).toHaveBeenCalledOnce();
    const card = d.card();
    expect(card?.hidden).toBe(false);
    expect(card?.querySelectorAll("[data-part]").length).toBeGreaterThan(0);
    expect(d.kept.get(BRIEFING_KEY)).toMatchObject({ morning: dayOf(at(7, 5)) });
    expect(d.kept.get(GREETED_KEY)).toBe(dayOf(at(7, 5)));
    expect(d.briefing.due()).toBe(false);
    document.dispatchEvent(new Event("visibilitychange"));
    d.tick();
    await d.settle();
    expect(d.said).toHaveLength(1);
  });

  it("held while do-not-disturb, a locked screen or her listening, then given", async () => {
    const dnd = desk({ settings: { "desk.notify.dnd": true } });
    await dnd.settle();
    expect(dnd.said).toEqual([]);
    dnd.set("desk.notify.dnd", false);
    await dnd.settle();
    expect(dnd.said).toHaveLength(1);

    const locked = desk({ locked: true });
    await locked.settle();
    expect(locked.said).toEqual([]);
    locked.lock(false);
    await locked.settle();
    expect(locked.said).toHaveLength(1);

    const listening = desk({ now: at(7, 30) });
    listening.store.set({ eris: { ...listening.store.get().eris, state: "listening" } });
    await listening.settle();
    expect(listening.said).toEqual([]);
    listening.store.set({ eris: { ...listening.store.get().eris, state: "idle" } });
    await listening.settle();
    expect(listening.said).toHaveLength(1);
  });

  it("the evening wrap-up comes at its time while the desk shows", async () => {
    const d = desk({ now: at(17, 59), stored: { [BRIEFING_KEY]: { morning: dayOf(at(7)) } } });
    await d.settle();
    expect(d.said).toEqual([]);
    d.later(60_000);
    d.tick();
    await d.settle();
    expect(d.said).toHaveLength(1);
    expect(d.kept.get(BRIEFING_KEY)).toMatchObject({ evening: dayOf(at(18)) });
  });

  it("desk.briefing.show answers the lines and shows the card", async () => {
    const d = desk({ now: at(9), stored: { [BRIEFING_KEY]: { morning: dayOf(at(7)) } } });
    await d.settle();
    expect(d.said).toEqual([]);
    const spec = d.commands.get("desk.briefing.show");
    expect(spec?.agent?.readOnly).toBe(true);
    const answer = (await spec?.run({}, undefined as never)) as { speech: string; rows: unknown[] };
    expect(answer.speech).toContain("Stand-up");
    expect(answer.rows.length).toBeGreaterThan(0);
    expect(d.said).toEqual([]);
    expect(d.card()?.hidden).toBe(false);
  });

  it("desk.briefing.show never waits on a question the person has not answered (#1643)", async () => {
    const d = desk({
      now: at(9),
      stored: { [BRIEFING_KEY]: { morning: dayOf(at(7)) } },
      unanswered: true,
    });
    await d.settle();
    const show = d.commands.get("desk.briefing.show");
    const started = Date.now();
    const first = (await show?.run({}, undefined as never)) as { speech: string; late?: string[] };
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(first.late).toEqual(expect.arrayContaining(["schedule", "mail"]));
    expect(first.speech).not.toContain("Stand-up");
    // The question stays open: once the person answers, the next briefing has the schedule.
    d.answer();
    await d.settle();
    const next = (await show?.run({}, undefined as never)) as { speech: string; late?: string[] };
    expect(next.late).toBeUndefined();
    expect(next.speech).toContain("Stand-up");
  });

  it("a briefing due at its time is given though a question stays unanswered (#1643)", async () => {
    const d = desk({ unanswered: true });
    await new Promise((resolve) => setTimeout(resolve, 60));
    await d.settle();
    expect(d.said).toHaveLength(1);
    expect(d.said[0]).not.toContain("Stand-up");
  });

  it("on speakers she gives the quiet speech, in full with headphones, and waits out a meeting (ADR 0629)", async () => {
    const d = desk();
    await d.settle();
    expect(d.said[0]).toContain("Stand-up");
    const spoken = String(d.aloud.mock.calls[0]?.[0]);
    expect(spoken).not.toContain("Stand-up");
    expect(spoken).toContain("10:00");

    const OPEN: AttentionState = {
      active: [],
      unknown: [],
      voice: true,
      hud: true,
      listen: true,
      since: "",
    };
    const ears = desk({ room: { ...OPEN, output: "headphones" } as AttentionState });
    await ears.settle();
    expect(ears.aloud).toHaveBeenCalledWith(ears.said[0], "en");

    const meeting = desk({ room: { ...OPEN, active: ["meeting"], voice: false } });
    await meeting.settle();
    expect(meeting.said).toEqual([]);
    meeting.attention.take(OPEN);
    await meeting.settle();
    expect(meeting.said).toHaveLength(1);
  });

  it("away holds the briefing until the person is back (#1350)", async () => {
    const OPEN: AttentionState = {
      active: [],
      unknown: [],
      voice: true,
      hud: true,
      listen: true,
      since: "",
    };
    const d = desk({ room: { ...OPEN, active: ["away"], voice: false, listen: false } });
    await d.settle();
    expect(d.said).toEqual([]);
    d.attention.take(OPEN);
    await d.settle();
    expect(d.said).toHaveLength(1);
  });

  it("the briefing's speech is noted as said first (#1312)", async () => {
    const d = desk();
    await d.settle();
    expect(d.said).toHaveLength(1);
    expect(d.attention.lastSpoken()?.line).toBe(d.said[0]);
  });

  it("a briefing due while away goes to an open phone page and is not said again (#1371)", async () => {
    const OPEN: AttentionState = {
      active: [],
      unknown: [],
      voice: true,
      hud: true,
      listen: true,
      since: "",
    };
    const d = desk({ room: { ...OPEN, active: ["away"], voice: false, listen: false } });
    const phone = { call: vi.fn(async () => ({ delivered: 1 })) };
    offs.push(mountPhoneTell(phone as never, d.attention));
    await d.settle();
    expect(phone.call).toHaveBeenCalledOnce();
    const [method, params] = phone.call.mock.calls[0] as unknown as [
      string,
      { text: string; kind: string },
    ];
    expect(method).toBe("phone.tell");
    expect(params.kind).toBe("briefing");
    expect(params.text).toContain("Stand-up");
    expect(d.said).toEqual([]);
    expect(d.card()?.hidden).toBe(false);
    d.attention.take(OPEN);
    await d.settle();
    expect(d.said).toEqual([]);
    expect(d.aloud).not.toHaveBeenCalled();
  });
});
