// Two people's desks whose Erises know each other (ADR 0963), for this folder's tests: on each the
// real questions, her island and the friends' part, over one manual clock; between them a stand-in for
// the core and endue AI's relay that hands each message over and brings its answer back. Not a test
// file itself.
import type {
  BridgeEvent,
  EventItem,
  Friend,
  FriendMessage,
  FriendsStatus,
  FriendsUnanswered,
} from "@endue-ai/bridge";
import { vi } from "vitest";
import type { Attention } from "../attention/state";
import { ManualClock } from "../clock";
import { answerAsk, mountAsks } from "../eris/ask-mount";
import type { HudAct, HudView } from "../eris/hud";
import { mountHud } from "../eris/hud-mount";
import { useLines } from "../eris/lines";
import { trackOn } from "../eris/tasks";
import type { ShellCtx } from "../shell/context";
import { Store, sampleState } from "../shell/state";
import { mountFriends } from "./mount";
import { MEET } from "./tool";
import { Apps } from "./town-apps-test";

type Params = Record<string, unknown>;
type Handler = (args: unknown) => unknown;

export interface Desk {
  name: string;
  store: Store;
  ctx: ShellCtx;
  /** Every view of her island, the last one now. */
  island: (HudView | null)[];
  /** What she said aloud. */
  aloud: string[];
  /** The commands run, but her own. */
  ran: { id: string; args: Params }[];
  /** What this desk's friends.send and friends.reply carried. */
  sent: Params[];
  kept: Map<string, unknown>;
  status: FriendsStatus;
  events: EventItem[];
  apps: Apps;
  /** Why the calendar does not open, or its save fails. */
  fails: Set<string>;
  /** Its Eris is not running: what is written to it waits. */
  asleep: boolean;
  here: { voice: boolean; hud: boolean; active: string[] };
  /** Her turn calls the tool. */
  meet(args: Params): Promise<Params>;
  /** Run a command, as her turn or the palette does. */
  run(id: string, args?: Params): Promise<Params>;
  /** The person answers her question in words. */
  say(line: string): Promise<string | undefined>;
  press(yes: boolean): Promise<void>;
  tell(event: BridgeEvent): Promise<void>;
  /** The desk starts again, with what it kept. */
  restart(): void;
  dispose(): void;
}

export interface Town {
  clock: ManualClock;
  sky: Desk;
  jimin: Desk;
  /** Time passes, a tenth of a second at a time. */
  pass(ms: number): Promise<void>;
  /** The answers on their way are lost with this problem. */
  lose?: FriendsUnanswered;
  dispose(): void;
}

/** Thursday, 24 December 2026, ten past two in the afternoon. */
export const NOW = new Date(2026, 11, 24, 14, 10).getTime();
export const DID = "did:wba:endue.id:agents:";

export const settle = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

export const event = (day: number, from: number, to: number, title: string): EventItem =>
  ({
    id: `${day}-${from}-${title}`,
    kind: "event",
    title,
    source: { connector: "desk.calendar", instance: "mac" },
    updatedAt: "2026-12-20T00:00:00Z",
    start: new Date(2026, 11, day, 0, from * 60).toISOString(),
    end: new Date(2026, 11, day, 0, to * 60).toISOString(),
    raw: { calendarId: "home" },
  }) as EventItem;

const friend = (handle: string, name: string): Friend => ({
  id: `${DID}${handle}`,
  handle,
  name,
  since: "2026-12-01T00:00:00Z",
  freeTimes: true,
});

export function town(options: { hold?: number } = {}): Town {
  const clock = new ManualClock();
  const here = {} as Town;
  let number = 0;
  /** Messages a desk has taken and not answered: who waits for them, by the relay's number. */
  const open = new Map<string, { from: Desk; task: string }>();
  const other = (desk: Desk) => (desk === here.sky ? here.jimin : here.sky);

  const deliver = (from: Desk, task: string, message: FriendMessage, until?: string): void => {
    const to = other(from);
    const answer = (more: Params) =>
      void from.tell({ event: "friends.answered", data: { task, ...more } } as BridgeEvent);
    clock.after(options.hold ?? 300, () => {
      if (here.lose) return answer({ problem: here.lose });
      if (to.asleep) {
        if (!until || Date.parse(until) <= NOW + clock.now()) return answer({ problem: "offline" });
        return deliver(from, task, message, until);
      }
      const known = to.status.friends.find((f) => f.id === `${DID}${from.name}`);
      if (!known) return answer({ problem: "refused" });
      number += 1;
      open.set(`rt-${number}`, { from, task });
      const data = { task: `rt-${number}`, from: known, message };
      void to.tell({ event: "friends.message", data });
    });
  };

  const make = (name: string, called: string, status: FriendsStatus, events: EventItem[]): Desk => {
    const sample = sampleState("ko", 0);
    const [mode] = sample.modes;
    if (!mode) throw new Error("no profile");
    const { eris } = mode;
    const store = new Store({
      ...sample,
      // A profile that lets her speak.
      modes: [{ ...mode, eris: { ...eris, manner: { ...eris.manner, voice: true } } }],
      agents: [],
      localAgents: [],
      erisTasks: [],
    });
    const listeners = new Set<(event: BridgeEvent) => void>();
    const acts = new Set<(act: HudAct) => void>();
    const commands = new Map<string, Handler>();
    const desk = {
      name,
      store,
      island: [],
      aloud: [],
      ran: [],
      sent: [],
      kept: new Map(),
      status,
      events,
      fails: new Set(),
      asleep: false,
      here: { voice: true, hud: true, active: [] },
    } as unknown as Desk;
    desk.apps = new Apps((event) => {
      for (const listener of [...listeners]) listener(event);
    }, desk.fails);
    commands.set("desk.apps.open", (args) => {
      desk.apps.open((args as { app: string }).app);
      return {};
    });
    const call = async (method: string, params: Params): Promise<unknown> => {
      if (desk.fails.has(method)) throw new Error(`${method} failed`);
      if (method.startsWith("app.")) return desk.apps.call(method, params);
      switch (method) {
        case "friends.status":
          return { status: desk.status };
        case "friends.answer": {
          desk.sent.push({ method, ...params });
          return { status: desk.status };
        }
        case "friends.send": {
          desk.sent.push(params);
          number += 1;
          const task = `t-${number}`;
          deliver(desk, task, params.message as FriendMessage, params.until as string);
          return { task };
        }
        case "friends.reply": {
          desk.sent.push(params);
          const waits = open.get(params.task as string);
          if (!waits) throw new Error("no such message");
          if (!params.waiting) open.delete(params.task as string);
          const { task: _, ...more } = params;
          const said = params.message || params.waiting ? more : { problem: "refused" };
          const data = { task: waits.task, ...said };
          clock.after(options.hold ?? 300, () => {
            void waits.from.tell({ event: "friends.answered", data } as BridgeEvent);
          });
          return {};
        }
        case "store.get":
          return { value: structuredClone(desk.kept.get(params.key as string)) ?? null };
        case "store.set":
          desk.kept.set(params.key as string, structuredClone(params.value));
          return {};
        case "perm.request":
          return { granted: !desk.fails.has("calendar") };
        case "data.query":
          return { items: desk.events };
        default:
          return { approvals: [], routines: [], held: [] };
      }
    };
    const core = {
      call,
      onEvent: (listener: (event: BridgeEvent) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const run = async (id: string, args: Params = {}) => {
      desk.ran.push({ id, args });
      if (desk.fails.has(id)) throw new Error(`${id} failed`);
      return commands.get(id)?.(args) ?? {};
    };
    const ctx = {
      store,
      platform: "mac",
      attention: {
        now: () => desk.here,
        watch: () => () => {},
        holds: () => false,
        spoke: vi.fn(),
      } as unknown as Attention,
      runtime: {
        commands: {
          list: () => [],
          has: () => true,
          define: (id: string, spec: { run: Handler }) => {
            commands.set(id, spec.run);
            return () => commands.delete(id);
          },
          run,
        },
        apps: { mounted: () => [...desk.apps.held.keys()], stores: desk.apps.stores },
        settings: { get: (_: string, fallback: unknown) => fallback, onChange: () => () => {} },
        notify: vi.fn(),
      },
      bridge: {
        hud: {
          show: (view: HudView | null) => desk.island.push(view),
          acts: (listener: (act: HudAct) => void) => {
            acts.add(listener);
            return () => acts.delete(listener);
          },
        },
      },
      eris: { say: vi.fn(), setState: vi.fn() },
      ticker: Object.assign(clock, { animate: () => Promise.resolve(), add: () => () => {} }),
      reduced: () => true,
      wall: () => NOW + clock.now(),
      keyOf: () => undefined,
      tr: (key: string) => key,
    } as unknown as ShellCtx;
    const speak = (text: string) => {
      desk.aloud.push(text);
      return null;
    };
    const mount = () => [
      mountHud(ctx, () => {}).dispose,
      mountAsks(ctx, core as never, { speak, random: () => 0.5 }),
      mountFriends(ctx, core as never, speak),
      // A press on her island is the line it stands for.
      useLines(store, async (line) => answerAsk(ctx, line)),
    ];
    let offs = mount();
    return Object.assign(desk, {
      ctx,
      tell: async (event: BridgeEvent) => {
        for (const listener of [...listeners]) listener(event);
        await settle();
      },
      meet: async (args: Params) => {
        const task = trackOn(ctx, `${called}이랑 다음 주에 저녁 약속 잡아 줘`, true);
        task.step({ kind: "tool", callId: "c1", command: MEET, provider: "desk" } as never);
        const answer = await run(MEET, args);
        task.step({ kind: "tool-result", callId: "c1", command: MEET, provider: "desk" } as never);
        return answer as Params;
      },
      run: async (id: string, args?: Params) => (await run(id, args)) as Params,
      say: async (line: string) => {
        const answer = await answerAsk(ctx, line);
        await settle();
        return answer;
      },
      press: async (yes: boolean) => {
        const id = desk.island.at(-1)?.answers?.id;
        if (!id) throw new Error(`${name} is not asked`);
        for (const act of acts) act({ act: "answer", id, yes });
        await settle();
      },
      restart: () => {
        for (const off of offs) off();
        store.set(() => ({ erisTasks: [] }));
        desk.island.length = 0;
        desk.apps.restart();
        offs = mount();
      },
      dispose: () => {
        for (const off of offs) off();
      },
    });
  };
  const status = (me: string, name: string, one: Friend): FriendsStatus => ({
    state: "on",
    me: { handle: me, name },
    friends: [one],
    waiting: [],
    asked: [],
  });
  return Object.assign(here, {
    clock,
    // Her dentist runs until eight on Monday, and Friday is the family's.
    sky: make("sky", "지민", status("sky", "하늘", friend("jimin", "지민")), [
      event(28, 18, 20, "치과"),
      event(29, 15, 16.5, "디자인 리뷰"),
      event(32, 17, 20, "가족 저녁"),
      event(31, 15, 16, "주간 회의"),
    ]),
    jimin: make("jimin", "하늘", status("jimin", "지민", friend("sky", "하늘")), [
      event(28, 19, 21, "필라테스"),
      event(29, 18, 21, "야근"),
      event(30, 15, 17, "외부 미팅"),
    ]),
    pass: async (ms: number) => {
      for (let left = ms; left > 0; left -= 100) {
        clock.advance(Math.min(100, left));
        await settle();
      }
    },
    dispose: () => {
      here.sky.dispose();
      here.jimin.dispose();
    },
  });
}
