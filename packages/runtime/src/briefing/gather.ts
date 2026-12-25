/**
 * What the briefing is made of (ADR 0626), gathered on the computer: events and important unread
 * mail from the desk's index (asked once, `feed/reads.ts`), runs of the index (work, never one
 * command an agent called) and of routines that ended in its window, what waits on the person, and in the evening the routines due tonight and
 * what still runs. A part switched off is not read; a read that fails is empty, never an error. A
 * question to the person (may Eris read the calendar, the mail) and the weather are waited for at
 * most `wait`: a part still unanswered then is left out and named in `late`, and the question stays
 * open, so a later briefing has its answer (#1643). A no turns the part off (`allowedFor`).
 */
import type { BridgeClient, EventItem, Language, MessageItem, RunItem } from "@endue-ai/bridge";
import { waitingNow } from "../eris/waiting";
import { type AskedKind, allowedFor, readsOf } from "../feed/reads";
import { important } from "../feed/rules";
import { vipOf } from "../feed/settings";
import type { ShellCtx } from "../shell/context";
import { partOn, timeOf } from "./settings";
import type { BriefingKind, Ended, Facts, Part, Upcoming, Weather } from "./types";
import { type Given, midnight, sinceOf, timeOn } from "./when";

const HOUR = 3600_000;
/** How far back unread mail is looked for. */
const MAIL_DAYS = 3;
/**
 * The most events, unread mail and ended runs read, page after page: what is counted or picked
 * from is never one page's worth. Past it, the count says "more than".
 */
const MANY = 1000;
/** The most routine runs `routines.runs` answers. */
const ROUTINE_RUNS = 200;
/** One command an agent called is a step of its work, not work of its own (ADR 0100). */
const WORK = { field: "command", op: "exists", value: false } as const;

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
    within(allowedFor(reads, asked, settings), options.wait, false, () => late.add(part));

  const events = async (): Promise<EventItem[]> => {
    if (!on("schedule") || !(await allowed("event", "schedule"))) return [];
    const found = await reads.queryMany<EventItem>(
      "event",
      {
        where: [
          { field: "start", op: "gte", value: iso(today) },
          { field: "start", op: "lt", value: iso(midnight(now, morning ? 1 : 2)) },
        ],
        sort: [{ field: "start", dir: "asc" }],
      },
      MANY,
    );
    return found.items;
  };

  const mail = async (): Promise<MessageItem[]> => {
    if (!on("mail") || !(await allowed("message", "mail"))) return [];
    // Importance is read from each message (flagged, a named sender, urgent words), so every unread
    // one of the window is read: a busy inbox's newest page would hide the important ones.
    const unread = await reads.queryMany<MessageItem>(
      "message",
      {
        where: [
          { field: "unread", op: "eq", value: true },
          { field: "receivedAt", op: "gt", value: iso(now - MAIL_DAYS * 24 * HOUR) },
        ],
        sort: [{ field: "receivedAt", dir: "desc" }],
      },
      MANY,
    );
    const vip = vipOf(settings);
    return unread.items.filter((message) => important(message, vip));
  };

  const ended = async (): Promise<{ ended: Ended[]; more: boolean }> => {
    if (!on("overnight")) return { ended: [], more: false };
    const since = morning ? sinceOf(options.given, now) : today;
    const [runs, routines] = await Promise.all([
      reads
        .queryMany<RunItem>(
          "run",
          {
            where: [{ field: "endedAt", op: "gt", value: iso(since) }, WORK],
            sort: [{ field: "endedAt", dir: "desc" }],
          },
          MANY,
        )
        .catch(() => ({ items: [] as RunItem[], more: false })),
      core.call("routines.runs", { since: iso(since), limit: ROUTINE_RUNS }).then(
        ({ runs }) => runs,
        () => [],
      ),
    ]);
    const out: Ended[] = [];
    for (const run of runs.items) {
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
    const more = runs.more || routines.length >= ROUTINE_RUNS;
    return { ended: out.sort((a, b) => b.at - a.at), more };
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
          where: [{ field: "state", op: "eq", value: "running" }, WORK],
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
    ended().catch(() => ({ ended: [], more: false })),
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
    ended: r.ended,
    ...(r.more ? { endedMore: true } : {}),
    waiting: on("waiting") ? waitingNow(ctx.store) : [],
    tonight: t.tonight,
    running: t.running,
    ...(late.size > 0 ? { late: [...late] } : {}),
  };
}
