// What the Today card reads (ADR 0813): today's events and their overlaps, the open tasks due by
// tonight, the unread messages newest first; a kind the index holds nothing of counts as not
// connected, and a refused read as failed, never as an error.
import { expect, it } from "vitest";
import type { EventItem, Item, MessageItem, TaskItem } from "../../../packages/bridge/src/index";
import { clashesOf, dayOf, dueOf, readDay, sourcesOf } from "../ui/day.js";
import { hostWith } from "./host";

const at = (hour: number, minute = 0, day = 18) => new Date(2026, 11, day, hour, minute).getTime();
const iso = (ms: number) => new Date(ms).toISOString();
const NOW = at(8, 30);
const CALENDAR = { connector: "desk.calendar", instance: "default" };
const REMINDERS = { connector: "desk.reminders", instance: "default" };
const MAIL = { connector: "desk.mail", instance: "work" };

const event = (id: string, start: number, end: number, extra: Partial<EventItem> = {}) =>
  ({
    kind: "event",
    id,
    source: CALENDAR,
    title: id,
    updatedAt: iso(at(0)),
    start: iso(start),
    end: iso(end),
    ...extra,
  }) as EventItem;
const task = (id: string, due: number | undefined, extra: Partial<TaskItem> = {}) =>
  ({
    kind: "task",
    id,
    source: REMINDERS,
    title: id,
    updatedAt: iso(at(0)),
    status: "open",
    ...(due === undefined ? {} : { due: iso(due) }),
    ...extra,
  }) as TaskItem;
const message = (id: string, received: number, unread = true) =>
  ({
    kind: "message",
    id,
    source: MAIL,
    title: id,
    updatedAt: iso(received),
    from: { name: "Mina" },
    receivedAt: iso(received),
    unread,
  }) as MessageItem;

it("the day runs from local midnight to the next", () => {
  expect(dayOf(NOW)).toEqual({ from: at(0), to: at(0, 0, 19) });
});

it("counts the timed events that overlap another, all-day ones aside", () => {
  const standup = event("standup", at(9, 30), at(9, 45));
  const review = event("review", at(11), at(12));
  const lunch = event("lunch", at(11, 30), at(13));
  const holiday = event("holiday", at(0), at(0, 0, 19), { allDay: true });
  expect(clashesOf([standup, holiday])).toBe(0);
  expect(clashesOf([standup, review, lunch, holiday])).toBe(2);
  // Back to back is no overlap.
  expect(clashesOf([event("a", at(9), at(10)), event("b", at(10), at(11))])).toBe(0);
});

it("says a task is late, due by an hour, or names its list", () => {
  const { from } = dayOf(NOW);
  expect(dueOf(task("old", at(17, 0, 17)), from)).toEqual({ kind: "late" });
  expect(dueOf(task("quote", at(18)), from)).toEqual({ kind: "by", at: at(18) });
  expect(dueOf(task("dentist", at(0), { project: "Home" }), from)).toEqual({
    kind: "list",
    list: "Home",
  });
  expect(dueOf(task("someday", undefined), from)).toEqual({ kind: "list", list: "" });
});

it("reads today's events, what is due by tonight and the unread messages", async () => {
  const items: Item[] = [
    event("yesterday", at(10, 0, 17), at(11, 0, 17)),
    event("review", at(11), at(12)),
    event("standup", at(9, 30), at(9, 45)),
    event("tomorrow", at(10, 0, 19), at(11, 0, 19)),
    task("quote", at(18)),
    task("late", at(17, 0, 17)),
    task("next week", at(9, 0, 25)),
    task("done", at(9), { status: "done" }),
    message("old", at(22, 14, 17)),
    message("read", at(7), false),
    message("new", at(7, 50)),
  ];
  const { data } = await hostWith(items);
  const day = await readDay(data, NOW);
  expect(day.events.items.map((e) => e.id)).toEqual(["standup", "review"]);
  expect(day.events).toMatchObject({ connected: true, failed: false, clashes: 0 });
  expect(day.tasks.items.map((t) => t.id)).toEqual(["late", "quote"]);
  expect(day.messages.items.map((m) => m.id)).toEqual(["new", "old"]);
  expect(day.messages.count).toBe(2);
  expect(sourcesOf(day)).toEqual(["source.mac-calendar", "source.reminders", "source.messages"]);
});

it("a kind with nothing today is connected; one the index holds nothing of is not", async () => {
  const { data } = await hostWith([event("tomorrow", at(10, 0, 19), at(11, 0, 19))]);
  const day = await readDay(data, NOW);
  expect(day.events).toMatchObject({ items: [], connected: true, connectors: [] });
  expect(day.tasks).toMatchObject({ items: [], connected: false });
  expect(day.messages).toMatchObject({ items: [], connected: false, count: 0 });
  expect(sourcesOf(day)).toEqual([]);
});

it("a refused read is a part that failed, and the others still come", async () => {
  const { data } = await hostWith([task("quote", at(18))], { kinds: ["task"] });
  const day = await readDay(data, NOW);
  expect(day.tasks.items.map((t) => t.id)).toEqual(["quote"]);
  expect(day.events).toMatchObject({ connected: false, failed: true });
  expect(day.messages).toMatchObject({ connected: false, failed: true });
});

it("names the sources it read: another calendar and another task list by their kind", async () => {
  const other = { connector: "endue.google", instance: "me" };
  const { data } = await hostWith([
    event("review", at(11), at(12), { source: other }),
    task("quote", at(18), { source: other }),
  ]);
  expect(sourcesOf(await readDay(data, NOW))).toEqual(["source.calendar", "source.tasks"]);
});
