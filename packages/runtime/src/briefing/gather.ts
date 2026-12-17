/**
 * What the briefing is made of (ADR 0626), gathered on the computer: events and important unread
 * mail from the desk's index (asked once, `feed/reads.ts`), runs of the index and of routines that
 * ended in its window, what waits on the person, and in the evening the routines due tonight and
 * what still runs. A part switched off is not read; a read that fails is empty, never an error. A
 * question to the person (may Eris read the calendar, the mail) and the weather are waited for at
 * most `wait`: a part still unanswered then is left out and named in `late`, and the question stays
 * open, so a later briefing has its answer (#1643).
 */
import type { BridgeClient, EventItem, Language, MessageItem, RunItem } from "@endue-ai/bridge";
import { waitingNow } from "../eris/waiting";
import { type AskedKind, readsOf } from "../feed/reads";
import { important } from "../feed/rules";
import { vipOf } from "../feed/settings";
import type { ShellCtx } from "../shell/context";
import { partOn, timeOf } from "./settings";
import type { BriefingKind, Ended, Facts, Part, Upcoming, Weather } from "./types";
import { type Given, midnight, sinceOf, timeOn } from "./when";

const HOUR = 3600_000;
/** How far back unread mail is looked for. */
const MAIL_DAYS = 3;
const LIMIT = 50;

type Ctx = Pick<ShellCtx, "store" | "runtime">;

export interface GatherOptions {
  now: number;
  given: Given;
  greeting: string;
  /** The weather for [from, to), or undefined when it cannot be asked. */
  weather(from: number, to: number): Promise<Weather | undefined>;
  /** How long a question to the person or the weather is waited for, in ms. */
  wait: number;
}

const iso = (ms: number) => new Date(ms).toISOString();
const quiet = <T>(read: Promise<T[]>): Promise<T[]> => read.catch(() => []);

/** What `work` answers within `ms`, else `late` (and `missed` is called); a failure is `late`. */
export function within<T>(work: Promise<T>, ms: number, late: T, missed: () => void): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      missed();
      resolve(late);
    }, ms);
    const done = (value: T) => {
      clearTimeout(timer);
      resolve(value);
    };
    work.then(done, () => done(late));
  });
}

export async function gather(
  ctx: Ctx,
  core: Pick<BridgeClient, "call">,
  kind: BriefingKind,
  options: GatherOptions,
): Promise<Facts> {
  const settings = ctx.runtime.settings;
  const lang = (): Language => ctx.store.get().lang;
  const on = (part: Parameters<typeof partOn>[1]) => partOn(settings, part);
  const reads = readsOf(core, lang);
  const { now } = options;
  const morning = kind === "morning";
  const today = midnight(now);
  const late = new Set<Part>();
  const allowed = (asked: AskedKind, part: Part) =>
    within(reads.allowed(asked), options.wait, false, () => late.add(part));

  const events = async (): Promise<EventItem[]> => {
    if (!on("schedule") || !(await allowed("event", "schedule"))) return [];
    return reads.query<EventItem>("event", {
      where: [
        { field: "start", op: "gte", value: iso(today) },
        { field: "start", op: "lt", value: iso(midnight(now, morning ? 1 : 2)) },
      ],
      sort: [{ field: "start", dir: "asc" }],
      limit: LIMIT,
    });
  };

  const mail = async (): Promise<MessageItem[]> => {
    if (!on("mail") || !(await allowed("message", "mail"))) return [];
    const unread = await reads.query<MessageItem>("message", {
      where: [
        { field: "unread", op: "eq", value: true },
        { field: "receivedAt", op: "gt", value: iso(now - MAIL_DAYS * 24 * HOUR) },
      ],
      sort: [{ field: "receivedAt", dir: "desc" }],
      limit: LIMIT,
    });
    const vip = vipOf(settings);
    return unread.filter((message) => important(message, vip));
  };

  const ended = async (): Promise<Ended[]> => {
    if (!on("overnight")) return [];
    const since = morning ? sinceOf(options.given, now) : today;
    const [runs, routines] = await Promise.all([
      quiet(
        reads.query<RunItem>("run", {
          where: [{ field: "endedAt", op: "gt", value: iso(since) }],
          sort: [{ field: "endedAt", dir: "desc" }],
          limit: LIMIT,
        }),
      ),
      core.call("routines.runs", { since: iso(since), limit: LIMIT }).then(
        ({ runs }) => runs,
        () => [],
      ),
    ]);
    const out: Ended[] = [];
    for (const run of runs) {
      if (run.state !== "done" && run.state !== "failed") continue;
      out.push({ name: run.title, state: run.state, at: Date.parse(run.endedAt ?? run.updatedAt) });
    }
    for (const run of routines) {
      const state =
        run.state === "done"
          ? "done"
          : run.state === "failed" || run.state === "limited"
            ? "failed"
            : undefined;
      if (state && run.endedAt) out.push({ name: run.name, state, at: Date.parse(run.endedAt) });
    }
    return out.sort((a, b) => b.at - a.at);
  };

  const tonight = async (): Promise<{ tonight: Upcoming[]; running: string[] }> => {
    if (morning || !on("tonight")) return { tonight: [], running: [] };
    const until = timeOn(now, timeOf(settings, "morning"), 1);
    const [listed, runs] = await Promise.all([
      core.call("routines.list", {}).then(
        ({ routines }) => routines,
        () => [],
      ),
      quiet(
        reads.query<RunItem>("run", {
          where: [{ field: "state", op: "eq", value: "running" }],
          limit: 20,
        }),
      ),
    ]);
    const due: Upcoming[] = [];
    const running = runs.map((run) => run.title);
    for (const row of listed) {
      if (row.running) running.push(row.routine.name);
      const at = row.nextAt ? Date.parse(row.nextAt) : Number.NaN;
      if (row.routine.enabled && at > now && at < until) due.push({ name: row.routine.name, at });
    }
    return { tonight: due.sort((a, b) => a.at - b.at), running };
  };

  const window = morning
    ? { from: now, to: Math.max(midnight(now, 1), now + 6 * HOUR) }
    : { from: midnight(now, 1), to: midnight(now, 2) };
  const [e, m, r, t, w] = await Promise.all([
    quiet(events()),
    quiet(mail()),
    quiet(ended()),
    tonight().catch(() => ({ tonight: [], running: [] })),
    on("weather")
      ? within(options.weather(window.from, window.to), options.wait, undefined, () =>
          late.add("weather"),
        )
      : undefined,
  ]);
  return {
    kind,
    now,
    lang: lang(),
    greeting: options.greeting,
    ...(w ? { weather: w } : {}),
    events: e,
    mail: m,
    ended: r,
    waiting: on("waiting") ? waitingNow(ctx.store) : [],
    tonight: t.tonight,
    running: t.running,
    ...(late.size > 0 ? { late: [...late] } : {}),
  };
}
