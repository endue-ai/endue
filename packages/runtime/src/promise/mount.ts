/**
 * Eris keeps promises on the desk (ADR 0650): the book read back from the shell storage
 * (`eris-promises`) and written after each change; a look every second for what came due (what
 * came due while the desk was closed is due at the first look), told as the room allows
 * (`tell.ts`); what promises wait for watched (`events.ts`); the timers handed to her HUD; and her
 * `desk.promise.*` commands. The talk line and her spoken turns reach the keeper through the hub.
 */
import type { BridgeClient, EventItem, RunItem } from "@endue-ai/bridge";
import { DEFAULT_TIME, timeKey } from "../briefing/settings";
import { EARCONS_SETTING, earconContext, earcons } from "../eris/earcons";
import { replyVoice } from "../eris/local-voice";
import { mannerOf } from "../eris/manner";
import { voiceIf } from "../eris/mouth";
import { feedInlet } from "../feed/inlet";
import { readsOf } from "../feed/reads";
import type { ShellCtx } from "../shell/context";
import { Book } from "./book";
import { definePromiseCommands } from "./commands";
import { labelOf, promiseText } from "./copy";
import { type EventDeps, Watchers } from "./events";
import { hubFor } from "./hub";
import { Keeper } from "./keeper";
import { Teller } from "./tell";
import { saveTodo } from "./todo";
import type { DayTimes } from "./when";

export const PROMISES_KEY = "eris-promises";
const TICK_MS = 1000;
const SAVE_MS = 500;
const BUSY = ["listening", "thinking"];

type Ctx = Pick<ShellCtx, "store" | "eris" | "wall" | "bridge" | "runtime" | "attention">;
type Core = Pick<BridgeClient, "call" | "onEvent">;

export interface PromiseOptions {
  /** Run `run` now and every `ms`; answers what stops it. Timers by default. */
  every?: (ms: number, run: () => void) => () => void;
  /** Say a line aloud (the desk's voice by default); called only while her voice is on. */
  speak?: Parameters<typeof voiceIf>[1];
  /** The chime of a promise kept; the `due` earcon by default. */
  chime?: () => void;
}

const timers = (ms: number, run: () => void) => {
  run();
  const id = setInterval(run, ms);
  return () => clearInterval(id);
};
const iso = (ms: number) => new Date(ms).toISOString();

/** What `events.ts` reads, from the core: runs and events in the index, folders through fs.watch. */
function eventDeps(ctx: Ctx, core: Core, every: EventDeps["every"]): EventDeps {
  const lang = () => ctx.store.get().lang;
  const query = async <T>(kind: "run" | "event", query: object): Promise<T[]> => {
    const page = await core.call("data.query", {
      scope: { permission: "data:read", kinds: [kind] },
      query: { kinds: [kind], ...query },
    });
    return page.items.filter((item) => item.kind === kind) as T[];
  };
  return {
    attention: ctx.attention,
    locked: ctx.bridge.screen
      ? (listener) => ctx.bridge.screen?.locked(listener) ?? (() => {})
      : undefined,
    runs: async (since) => {
      const [going, recent] = await Promise.all([
        query<RunItem>("run", {
          where: [{ field: "state", op: "in", value: ["running", "waiting"] }],
          limit: 100,
        }),
        query<RunItem>("run", {
          where: [{ field: "updatedAt", op: "gt", value: iso(since) }],
          sort: [{ field: "updatedAt", dir: "desc" }],
          limit: 100,
        }),
      ]);
      return [...going, ...recent.filter((r) => !going.some((g) => g.id === r.id))];
    },
    meetingEnd: async (now, until) => {
      const reads = readsOf(core, lang);
      if (!(await reads.allowed("event"))) return undefined;
      const events = await reads.query<EventItem>("event", {
        where: [
          { field: "start", op: "lt", value: iso(until) },
          { field: "end", op: "gt", value: iso(now) },
        ],
        sort: [{ field: "start", dir: "asc" }],
        limit: 5,
      });
      const ends = events.map((e) => Date.parse(e.end)).filter(Number.isFinite);
      return ends[0];
    },
    watch: async (path, created) => {
      const scope = {
        permission: "fs:read" as const,
        paths: [`${path.replace(/[\\/]+$/u, "")}/**`],
      };
      const reason = promiseText(lang(), "ask.files");
      const { granted } = await core.call("perm.request", { permission: scope, reason });
      if (!granted) return undefined;
      const { watchId } = await core.call("fs.watch", { path, recursive: false, scope });
      return core.onEvent((event) => {
        if (event.event !== "fs.changed" || event.data.watchId !== watchId) return;
        if (event.data.change === "created") created(event.data.path);
      });
    },
    every,
    now: () => ctx.wall(),
  };
}

export function mountPromises(ctx: Ctx, core: Core, options: PromiseOptions = {}): () => void {
  const { store } = ctx;
  const settings = ctx.runtime.settings;
  const hub = hubFor(store);
  const every = options.every ?? timers;
  const lang = () => store.get().lang;
  const times = (): DayTimes => {
    const time = (kind: "morning" | "evening") => {
      const value = settings.get<unknown>(timeKey(kind));
      return typeof value === "string" ? value : DEFAULT_TIME[kind];
    };
    return { morning: time("morning"), evening: time("evening") };
  };
  const aloud = voiceIf(
    () => mannerOf(store.get()).voice,
    options.speak ?? replyVoice(ctx.bridge.voice),
  );
  const sounds = earcons({
    on: () => settings.get<unknown>(EARCONS_SETTING) !== false,
    context: earconContext,
  });
  const chime = options.chime ?? (() => sounds.play("due"));
  let locked = false;
  let mounted = true;
  let held: Teller | undefined;
  const offs: (() => void)[] = [];

  const start = (kept: unknown) => {
    const book = new Book(kept);
    const keeper = new Keeper({
      book,
      now: ctx.wall,
      lang,
      times,
      todo: (title, at) => saveTodo({ core, commands: ctx.runtime.commands, lang }, title, at),
    });
    const teller = new Teller({
      out: {
        say: (line) => {
          ctx.eris.say(line);
          aloud(line, lang());
        },
        show: (line) => {
          ctx.eris.say(line);
          hub.show(line, ctx.wall());
        },
        chime,
      },
      lang,
      attention: ctx.attention,
      locked: () => locked,
      busy: () => BUSY.includes(store.get().eris.state),
      // Cancelled, or put off again since: what was held is not said.
      stands: (id) => !book.cancelled(id) && book.get(id)?.state !== "waiting",
      record: (pledge, line) =>
        feedInlet(store).put({
          key: `promise:${pledge.id}`,
          source: "promise",
          importance: "urgent",
          line,
          at: ctx.wall(),
        }),
      now: ctx.wall,
    });
    const watchers = new Watchers(book, eventDeps(ctx, core, every));
    held = teller;

    let saving: ReturnType<typeof setTimeout> | undefined;
    const save = () => void ctx.bridge.storage.set(PROMISES_KEY, book.toJSON()).catch(() => {});
    const look = () => {
      const now = ctx.wall();
      for (const pledge of book.due(now)) {
        book.told(pledge.id, now);
        teller.tell(pledge);
      }
      book.prune(now);
      hub.setTimers(
        book.timers().map((t) => ({
          id: t.id,
          label: labelOf(t, now),
          at: t.at ?? now,
          length: t.length ?? 0,
        })),
      );
    };
    hub.keeper = keeper;
    watchers.sync();
    offs.push(
      book.onChange(() => {
        watchers.sync();
        clearTimeout(saving);
        saving = setTimeout(save, SAVE_MS);
      }),
      definePromiseCommands(ctx.runtime.commands, { keeper, now: ctx.wall, lang, times }),
      store.watch(
        (s) => s.eris.state,
        () => teller.again(),
      ),
      every(TICK_MS, look),
      () => {
        clearTimeout(saving);
        save();
        watchers.dispose();
        teller.dispose();
        if (hub.keeper === keeper) hub.keeper = undefined;
        held = undefined;
        hub.setTimers([]);
      },
    );
  };

  // A locked screen holds what came due until it unlocks.
  offs.push(
    ctx.bridge.screen?.locked((now) => {
      locked = now;
      if (!now) held?.again();
    }) ?? (() => {}),
  );
  void ctx.bridge.storage
    .get<unknown>(PROMISES_KEY)
    .catch(() => undefined)
    .then((kept) => {
      if (mounted) start(kept);
    });

  return () => {
    mounted = false;
    for (const off of offs.splice(0).reverse()) off();
    sounds.dispose();
  };
}
