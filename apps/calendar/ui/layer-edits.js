// Edits to the system calendar's events (ADR 0481). `.add`, `.update` and `.delete` on a system
// calendar keep a pending change of that calendar, as an edit of a file waits in its buffer, and
// `.save { calendar }` sends the calendar's batch to the desk's `desk.calendar.save`, made for the
// agent that asked: the person then sees one card, the core's, which names the calendar and its
// account. A system calendar is named by its title or as `desk.calendar:<calendar id>`.
import { rfc3339 } from "./ical/values.js";
import { isLayerId } from "./layer.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("./ical/zones.js").Zone} Zone
 * @typedef {{ wall: number, date: boolean, instant?: number }} TimeArg
 * @typedef {{ id: string, name: string, changes: Array<Record<string, unknown>> }} Batch
 */

const SAVE = "desk.calendar.save";
const NAMED = "desk.calendar:";
const HOUR = 3_600_000;
/** The span a change of a repeating event reaches, in the connector's words. */
const SPANS = /** @type {Record<string, string>} */ ({
  one: "this",
  following: "following",
  all: "all",
});

/**
 * @param {Pick<AppContext, "commands">} ctx
 * @param {object} host
 * @param {ReturnType<typeof import("./layer.js").createLayer>} host.layer
 * @param {() => Zone} host.display
 * @param {(value: unknown, zone: Zone) => TimeArg | undefined} host.timeArg
 */
export function createLayerEdits(ctx, host) {
  /** @type {Map<string, Batch>} by calendar id */
  const pending = new Map();

  /** The system calendar `name` names, if it names one. */
  const calendarOf = (/** @type {unknown} */ name) => {
    if (typeof name !== "string" || !name) return undefined;
    const id = name.startsWith(NAMED) ? name.slice(NAMED.length) : undefined;
    const idOf = (/** @type {string} */ key) => key.split("/").slice(2).join("/");
    const found = host.layer
      .sources()
      .find((s) => (id === undefined ? s.name === name : idOf(s.key) === id));
    return found && { id: idOf(found.key), name: found.name };
  };

  const queue = (/** @type {{ id: string, name: string }} */ cal, change = {}) => {
    const batch = pending.get(cal.id) ?? { ...cal, changes: [] };
    batch.changes.push(change);
    pending.set(cal.id, batch);
    return { calendar: cal.name, pending: batch.changes.length };
  };

  /** A time argument as RFC 3339 with the display zone's offset. */
  const at = (/** @type {unknown} */ value, /** @type {string} */ key) => {
    const zone = host.display();
    const time = host.timeArg(value, zone);
    if (!time) throw new Error(`${key}: ${String(value)} is not a time.`);
    const instant = time.instant ?? zone.toUtc(time.wall);
    return rfc3339(instant, zone.offset(instant));
  };

  /** The system event an id names, and the calendar it is in. */
  const eventOf = (/** @type {unknown} */ id) => {
    const item = isLayerId(id) ? host.layer.item(/** @type {string} */ (id)) : undefined;
    if (!item) throw new Error(`There is no system calendar event ${String(id)}.`);
    const raw = /** @type {Record<string, unknown>} */ (item.raw ?? {});
    const calendar = calendarOf(`${NAMED}${String(raw.calendarId ?? "")}`);
    if (!calendar) throw new Error(`${item.title} is in no system calendar the desk shows.`);
    return { item, calendar };
  };

  const fields = (/** @type {Record<string, unknown>} */ args) => ({
    ...(typeof args.title === "string" && args.title.trim() ? { title: args.title.trim() } : {}),
    ...(typeof args.location === "string" ? { location: args.location } : {}),
    ...(typeof args.allDay === "boolean" ? { allDay: args.allDay } : {}),
  });

  return {
    /** Whether `.add` or `.save`'s `calendar` names a system calendar. */
    names: (/** @type {unknown} */ calendar) => calendarOf(calendar) !== undefined,
    add(/** @type {Record<string, unknown>} */ args) {
      const cal = calendarOf(args.calendar);
      if (!cal) throw new Error(`There is no system calendar ${String(args.calendar)}.`);
      if (typeof args.title !== "string" || !args.title.trim())
        throw new Error("Give the event's title.");
      const start = at(args.start, "start");
      const end = args.end === undefined ? undefined : at(args.end, "end");
      const until =
        end ?? rfc3339(Date.parse(start) + HOUR, host.display().offset(Date.parse(start)));
      return queue(cal, { do: "add", ...fields(args), start, end: until });
    },
    update(/** @type {Record<string, unknown>} */ args) {
      const { item, calendar } = eventOf(args.id);
      const span = SPANS[String(args.scope ?? "one")] ?? "this";
      return queue(calendar, {
        do: "update",
        id: item.id,
        span,
        ...fields(args),
        ...(args.newStart === undefined ? {} : { start: at(args.newStart, "newStart") }),
        ...(args.end === undefined ? {} : { end: at(args.end, "end") }),
      });
    },
    remove(/** @type {Record<string, unknown>} */ args) {
      const { item, calendar } = eventOf(args.id);
      const span = SPANS[String(args.scope ?? "one")] ?? "this";
      return queue(calendar, { do: "delete", id: item.id, span });
    },
    /** Send a system calendar's pending batch, made for `asker` when an agent asked. */
    async save(/** @type {unknown} */ calendar, /** @type {string | undefined} */ asker) {
      const cal = calendarOf(calendar);
      const batch = cal && pending.get(cal.id);
      if (!cal || !batch) return { calendar: cal?.name ?? null, saved: 0 };
      const args = { calendar: batch.id, changes: batch.changes };
      const options = asker && asker !== "desk" ? { onBehalfOf: asker } : undefined;
      const result = await ctx.commands.run(SAVE, args, options);
      pending.delete(cal.id);
      return { calendar: cal.name, saved: batch.changes.length, result };
    },
    /** The changes waiting for a save, by calendar name. */
    pending: () => Object.fromEntries([...pending.values()].map((b) => [b.name, b.changes.length])),
  };
}
