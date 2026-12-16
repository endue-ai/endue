/**
 * Where the rail's tiles read what the store does not hold (ADR 0710): the wall clock, once a
 * minute (and once a second while a timer runs); today's events from the desk's index, only once
 * the person has let the desk read the calendar (`perm.query` asks nobody; the clock's card asks
 * once, through the feed's shared answer, `feed/reads.ts`); the notices since the centre was last
 * open; do not disturb; the computer's sound, battery and radios, read from the core
 * (`system.state`) once the desk has started, every so often and again after the rail changes
 * them, one look at a time; and Eris's timers (`promise/hub.ts`). A look takes 0.3 to 1 s on a
 * Mac, and the desk's calls after it wait up to 250 ms for it (ADR 0169): two looks at a start held
 * the agent directory, and the start with it, 500 ms. A look at the computer never runs the System app's command: that would wake
 * the app, and its window opened at a start and again after it was closed (ADR 0782). The tiles
 * come with the System app all the same, whose commands make the rail's changes. Nothing here
 * leaves the computer, and a source the desk lacks stays empty.
 */
import type {
  BridgeClient,
  DataReadPermission,
  EventItem,
  SystemReadPermission,
  SystemState,
} from "@endue-ai/bridge";
import { readsOf } from "../feed/reads";
import { hubFor } from "../promise/hub";
import type { ShellCtx } from "./context";
import type { NextEvent, RailFacts } from "./rail-tiles";

export const SYSTEM_STATE = "endue.system.state";
export const SYSTEM_RADIOS = "endue.system.radios";
const DND = "desk.notify.dnd";
const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** How often each source is looked at again. */
export const EVERY = { system: 30 * SECOND, radios: 2 * MINUTE, calendar: 5 * MINUTE } as const;

type Core = Pick<BridgeClient, "call">;
type Calendar = "unknown" | "off" | "on";
const EVENTS: DataReadPermission = { permission: "data:read", kinds: ["event"] };
const COMPUTER: SystemReadPermission = { permission: "system:read" };

export interface RailSources {
  facts(): Pick<RailFacts, "now" | "next" | "unread" | "dnd" | "system" | "timers">;
  /** Today's events that have not ended, for the clock's card. */
  today(): readonly EventItem[];
  /** Whether the desk reads the calendar: unknown before the first look. */
  calendar(): Calendar;
  /** Ask the person to let the desk read the calendar (once per run), then read it. */
  askCalendar(): Promise<void>;
  /** Look at the computer again now: the rail just changed something. */
  refresh(): void;
  /** Show this of the computer at once, until the next look says what it is. */
  guess(patch: Partial<SystemState>): void;
  dispose(): void;
}

const iso = (ms: number) => new Date(ms).toISOString();
const endOfDay = (now: number) => {
  const day = new Date(now);
  day.setHours(24, 0, 0, 0);
  return day.getTime();
};

export function watchRail(ctx: ShellCtx, core: Core | undefined, changed: () => void): RailSources {
  const wall = () => (typeof ctx.wall === "function" ? ctx.wall() : Date.now());
  const commands = ctx.runtime?.commands;
  const settings = ctx.runtime?.settings;
  const notices = ctx.runtime?.notices;
  const hub = hubFor(ctx.store);
  let system: SystemState | undefined;
  let radios: Pick<SystemState, "wifi" | "bluetooth"> = {};
  let events: EventItem[] = [];
  let calendar: Calendar = "unknown";
  let alive = true;
  const told = () => {
    if (alive) changed();
  };
  const has = (id: string) => typeof commands?.has === "function" && commands.has(id);

  const lookSystem = async () => {
    if (!core || !has(SYSTEM_STATE)) return;
    const state = await core.call("system.state", { scope: COMPUTER });
    if (!state || typeof state.volume !== "number") return;
    system = state;
    told();
  };
  const lookRadios = async () => {
    if (!core || !has(SYSTEM_RADIOS)) return;
    const said: Partial<SystemState> | undefined = await core.call("system.state", {
      scope: COMPUTER,
      radios: true,
    });
    radios = {
      ...(said?.wifi ? { wifi: said.wifi } : {}),
      ...(said?.bluetooth ? { bluetooth: said.bluetooth } : {}),
    };
    told();
  };
  const lookCalendar = async () => {
    if (!core) return;
    const { grants } = await core.call("perm.query", { permission: EVENTS });
    if (grants.length === 0) {
      calendar = "off";
      events = [];
      return told();
    }
    calendar = "on";
    const now = wall();
    const page = await core.call("data.query", {
      scope: EVENTS,
      query: {
        kinds: ["event"],
        where: [
          { field: "end", op: "gt", value: iso(now) },
          { field: "start", op: "lt", value: iso(endOfDay(now)) },
        ],
        sort: [{ field: "start", dir: "asc" }],
        limit: 10,
      },
    });
    events = page.items.filter(
      (item): item is EventItem => item.kind === "event" && !(item as EventItem).allDay,
    );
    told();
  };
  // A failed look waits for the next one; the tile keeps what it had.
  const quietly = (look: () => Promise<void>) => () => void look().catch(() => {});
  // The looks at the computer go one after another, each once the one before it has answered.
  let looking = Promise.resolve();
  const inTurn = (look: () => Promise<void>) => () => {
    looking = looking.then(look).catch(() => {});
  };
  const timers: ReturnType<typeof setInterval>[] = [];
  const every = (ms: number, look: () => void) => {
    timers.push(setInterval(look, ms));
  };
  every(EVERY.system, inTurn(lookSystem));
  every(EVERY.radios, inTurn(lookRadios));
  every(EVERY.calendar, quietly(lookCalendar));
  quietly(lookCalendar)();
  // The first look at the computer, once the desk has started: the core's commands arrive with
  // the apps, and the start's own calls go first.
  void Promise.resolve(ctx.started ?? ctx.runtime?.apps?.ready ?? ctx.runtime?.ready)
    .then(() => {
      if (!alive) return;
      inTurn(lookSystem)();
      inTurn(lookRadios)();
    })
    .catch(() => {});

  // The minute turns: the clock's tile says the new time, on the minute.
  let minute: ReturnType<typeof setTimeout> | undefined;
  const nextMinute = () => {
    minute = setTimeout(
      () => {
        told();
        nextMinute();
      },
      MINUTE - (wall() % MINUTE) + 20,
    );
  };
  nextMinute();

  // A timer counts down by the second while one runs, and not at all otherwise.
  let second: ReturnType<typeof setInterval> | undefined;
  const followTimers = () => {
    const running = hub.timers().length > 0;
    if (running && second === undefined) second = setInterval(told, SECOND);
    if (!running && second !== undefined) {
      clearInterval(second);
      second = undefined;
    }
  };
  followTimers();
  const offs = [
    hub.watch(() => {
      followTimers();
      told();
    }),
    notices?.onChange?.(told) ?? (() => {}),
    settings?.onChange?.((keys: readonly string[]) => keys.includes(DND) && told()) ?? (() => {}),
  ];

  const nextOf = (now: number): NextEvent | null | undefined => {
    if (calendar !== "on") return undefined;
    const event = events.find((e) => Date.parse(e.end) > now);
    return event
      ? { title: event.title, start: Date.parse(event.start), end: Date.parse(event.end) }
      : null;
  };

  return {
    facts: () => {
      const now = wall();
      const unread = notices?.unread?.();
      return {
        now,
        next: nextOf(now),
        ...(unread !== undefined ? { unread } : {}),
        dnd: settings?.get?.<boolean>(DND, false) === true,
        ...(system ? { system: { ...system, ...radios } } : {}),
        timers: hub.timers(),
      };
    },
    today: () => events.filter((e) => Date.parse(e.end) > wall()),
    calendar: () => calendar,
    askCalendar: async () => {
      if (!core) return;
      await readsOf(core, () => ctx.store.get().lang).allowed("event");
      await lookCalendar().catch(() => {});
    },
    refresh: () => {
      inTurn(lookSystem)();
      inTurn(lookRadios)();
    },
    guess: (patch) => {
      if (!system) return;
      system = { ...system, ...patch };
      if (patch.wifi || patch.bluetooth) radios = { ...radios, ...patch };
      told();
    },
    dispose: () => {
      alive = false;
      for (const id of timers) clearInterval(id);
      clearTimeout(minute);
      if (second !== undefined) clearInterval(second);
      for (const off of offs) off();
    },
  };
}
