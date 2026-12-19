/**
 * What turning on the calendar or reminders in her walk gives at once (ADR 0816). The system's
 * calendar and reminders become the desk's sources (the built-in connectors, as Settings ›
 * Connections connects them), so her calendar and reminder tools work from that moment; for the
 * calendar the desk may read the events, and she says tomorrow from the person's own calendar
 * instead of the first run's sample day.
 */
import type { BridgeClient, EventItem, Language, SystemNeed } from "@endue-ai/bridge";
import { erisText } from "./copy";

/** The built-in connector each of the walk's permissions feeds. */
export const SOURCE_OF: Partial<Record<SystemNeed, string>> = {
  calendar: "desk.calendar",
  reminders: "desk.reminders",
};
const INSTANCE = "default";
const MANAGE = { permission: "connector:manage" as const };
const EVENTS = { permission: "data:read" as const, kinds: ["event" as const] };
/** The most events read for the day, and the longest title said. */
const MOST = 20;
const TITLE = 40;

type Core = Pick<BridgeClient, "call">;

/** Connect the source `need` feeds, unless it is, and read it now; false where it could not. */
export async function connectSource(core: Core, need: SystemNeed): Promise<boolean> {
  const connector = SOURCE_OF[need];
  if (!connector) return false;
  const listed = await core.call("connector.list", { scope: MANAGE }).catch(() => undefined);
  const there = listed?.connectors.some((c) => c.id === connector && c.instances.length > 0);
  if (!there) {
    const made = await core.call("connector.connect", { connector, scope: MANAGE }).then(
      () => true,
      () => false,
    );
    if (!made) return false;
  }
  return core.call("connector.sync", { connector, instance: INSTANCE, scope: MANAGE }).then(
    () => true,
    () => false,
  );
}

/** Let the desk read the calendar's events: the person has just turned the calendar on for her. */
export async function mayReadEvents(core: Core): Promise<boolean> {
  const held = await core
    .call("perm.query", { permission: EVENTS })
    .catch(() => ({ grants: [] as unknown[] }));
  if (held.grants.length > 0) return true;
  return core
    .call("perm.grant", {
      caller: "desk",
      permission: EVENTS,
      duration: "always",
      reason: "The calendar, turned on in her walk through the permissions",
      scope: { permission: "perm:manage" },
    })
    .then(
      () => true,
      () => false,
    );
}

/** Midnight `days` after the day of `now`, local time. */
const midnight = (now: number, days: number) => {
  const day = new Date(now);
  day.setHours(24 * days, 0, 0, 0);
  return day.getTime();
};

/** Tomorrow's events, earliest first; undefined where they could not be read. */
export async function tomorrowOf(core: Core, now: number): Promise<EventItem[] | undefined> {
  const iso = (ms: number) => new Date(ms).toISOString();
  const page = await core
    .call("data.query", {
      scope: EVENTS,
      query: {
        kinds: ["event"],
        where: [
          { field: "start", op: "gte", value: iso(midnight(now, 1)) },
          { field: "start", op: "lt", value: iso(midnight(now, 2)) },
        ],
        sort: [{ field: "start", dir: "asc" }],
        limit: MOST,
      },
    })
    .catch(() => undefined);
  return page?.items.filter((item): item is EventItem => item.kind === "event");
}

/** The first two timed events that overlap, earlier first. */
function overlap(events: readonly EventItem[]): [EventItem, EventItem] | undefined {
  for (let i = 0; i < events.length; i++) {
    for (let j = i + 1; j < events.length; j++) {
      const [a, b] = [events[i], events[j]];
      if (a && b && Date.parse(b.start) < Date.parse(a.end)) return [a, b];
    }
  }
  return undefined;
}

const short = (title: string) =>
  title.length > TITLE ? `${title.slice(0, TITLE - 1).trimEnd()}…` : title;

/** Tomorrow in her words: how many, the first, and two that overlap. */
export function dayLine(lang: Language, events: readonly EventItem[]): string {
  const t = (key: Parameters<typeof erisText>[1], params?: Record<string, string | number>) =>
    erisText(lang, key, params);
  if (events.length === 0) return t("guide.day.none");
  const clock = new Intl.DateTimeFormat(lang, { hour: "numeric", minute: "2-digit" });
  const at = (event: EventItem) => clock.format(Date.parse(event.start));
  const timed = [...events]
    .filter((e) => !e.allDay && Number.isFinite(Date.parse(e.start)))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const [first] = timed;
  const count = events.length;
  const lead = first
    ? t("guide.day.first", { count, time: at(first), title: short(first.title) })
    : t("guide.day.count", { count });
  const both = overlap(timed);
  if (!both) return lead;
  const [a, b] = both;
  const clash = t("guide.day.overlap", {
    time: at(b),
    first: short(a.title),
    second: short(b.title),
  });
  return `${lead} ${clash}`;
}

/** What `need`, just turned on, gives at once: its source connected and, for the calendar, tomorrow. */
export async function payoff(
  core: Core,
  need: SystemNeed,
  lang: Language,
  now: number,
): Promise<string | undefined> {
  if (!SOURCE_OF[need] || !(await connectSource(core, need))) return undefined;
  if (need !== "calendar" || !(await mayReadEvents(core))) return undefined;
  const events = await tomorrowOf(core, now);
  return events ? dayLine(lang, events) : undefined;
}
