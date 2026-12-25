/**
 * The person's own calendar for an appointment with a friend (ADR 0963): when it is taken, which is
 * all that is read of it, and the event once both people said yes. Whole days (a holiday, a
 * birthday) take no time of a day. Nothing read here leaves but the free stretches made of it.
 */
import type { BridgeClient, EventItem } from "@endue-ai/bridge";
import { readsOf } from "../feed/reads";
import { usualCalendar } from "../promised/people";
import type { ShellCtx } from "../shell/context";
import type { Meet } from "./meets";
import type { Span } from "./windows";
import { titleOf } from "./words";

const SAVE = "desk.calendar.save";
/** Events read for two weeks at most. */
const MOST = 1000;
/** An event may have begun this long before the days looked at. */
const BEFORE = 7 * 86_400_000;

export interface Diary {
  /** Ask now whether the calendar may be read, where nobody has yet. */
  ready(): Promise<boolean>;
  /** When the person is taken within `span`; undefined when the calendar may not be read. */
  busy(span: Span): Promise<Span[] | undefined>;
  /** Put what was agreed in the calendar; false when it did not go in. */
  save(meet: Meet): Promise<boolean>;
}

export function diaryOf(
  ctx: Pick<ShellCtx, "store" | "runtime">,
  core: Pick<BridgeClient, "call">,
): Diary {
  const lang = () => ctx.store.get().lang;
  const reads = readsOf(core, lang);
  const iso = (ms: number) => new Date(ms).toISOString();
  return {
    ready: () => reads.allowed("event"),
    busy: async ({ start, end }) => {
      if (!(await reads.allowed("event"))) return undefined;
      const query = {
        where: [
          { field: "start", op: "lte", value: iso(end) },
          { field: "start", op: "gte", value: iso(start - BEFORE) },
        ],
        sort: [{ field: "start", dir: "asc" }],
      };
      const read = await reads.queryMany<EventItem>("event", query, MOST).catch(() => undefined);
      if (!read) return undefined;
      return read.items
        .filter((event) => !event.allDay)
        .map((event) => ({ start: Date.parse(event.start), end: Date.parse(event.end) }))
        .filter((taken) => taken.end > start && taken.start < end);
    },
    save: async ({ friend, what, time, place }) => {
      const { commands } = ctx.runtime;
      const calendar = commands.has(SAVE) ? await usualCalendar(reads) : undefined;
      if (!calendar) return false;
      const change = {
        do: "add",
        title: titleOf(lang(), friend.name, what),
        start: iso(time.start),
        end: iso(time.end),
        ...(place ? { location: place } : {}),
      };
      return Promise.resolve(commands.run(SAVE, { calendar, changes: [change] })).then(
        () => true,
        () => false,
      );
    },
  };
}
