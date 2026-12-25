// What the Today card shows (ADR 0813), read from the desk's index under the app's data:read grant:
// today's events and how many of them overlap, the open tasks due by tonight (those already late
// first), and the unread messages with the newest on top. A kind the index holds nothing of at all
// counts as not connected, so the card offers its connection instead of saying "nothing today".
// Pure but for the reads, so the page and its tests share it.

/**
 * @typedef {import("@endue-ai/bridge").Item} Item
 * @typedef {import("@endue-ai/bridge").EventItem} EventItem
 * @typedef {import("@endue-ai/bridge").TaskItem} TaskItem
 * @typedef {import("@endue-ai/bridge").MessageItem} MessageItem
 * @typedef {{ query(query: object): Promise<{ items: Item[] }> }} Data
 *
 * @typedef {object} Part what one kind of the day holds
 * @property {boolean} connected whether the index holds any item of the kind
 * @property {boolean} failed whether reading it failed
 * @property {unknown} [error] why it failed
 * @property {string[]} connectors the connectors today's items came from
 *
 * @typedef {Part & { items: EventItem[], clashes: number }} Events
 * @typedef {Part & { items: TaskItem[] }} Tasks
 * @typedef {Part & { items: MessageItem[], count: number }} Messages
 * @typedef {{ from: number, to: number, events: Events, tasks: Tasks, messages: Messages }} Day
 */

/** The rows each part shows; the rest is named as a count. */
export const SHOWN = 4;
/** How many items a part reads at most; more unread messages than this read as "50+". */
export const MOST = 50;

const iso = (/** @type {number} */ ms) => new Date(ms).toISOString();
const at = (/** @type {string | undefined} */ time) => (time ? Date.parse(time) : Number.NaN);

/** Local midnight of the day `now` is in, and the next one. */
export function dayOf(/** @type {number} */ now) {
  const d = new Date(now);
  const from = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const to = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
  return { from, to };
}

/** How many timed events overlap another one. */
export function clashesOf(/** @type {EventItem[]} */ events) {
  const timed = events.filter((e) => !e.allDay && at(e.end) > at(e.start));
  let count = 0;
  for (const e of timed) {
    if (timed.some((o) => o !== e && at(o.start) < at(e.end) && at(o.end) > at(e.start))) count++;
  }
  return count;
}

const connectorsOf = (/** @type {Item[]} */ items) => [
  ...new Set(items.map((item) => item.source.connector)),
];

/**
 * Read one kind: its items for today, and when there are none, whether the index holds any of the
 * kind at all. A refused or failed read is a part that failed, never an error.
 * @template {Item} T
 * @param {Data} data @param {string} kind @param {object} query
 * @returns {Promise<Part & { items: T[] }>}
 */
async function readPart(data, kind, query) {
  try {
    const items = /** @type {T[]} */ (
      (await data.query({ kinds: [kind], ...query, limit: MOST })).items.filter(
        (item) => item.kind === kind,
      )
    );
    const connected =
      items.length > 0 || (await data.query({ kinds: [kind], limit: 1 })).items.length > 0;
    return { items, connected, failed: false, connectors: connectorsOf(items) };
  } catch (error) {
    return { items: [], connected: false, failed: true, error, connectors: [] };
  }
}

/** Everything the card shows for the day `now` is in. */
export async function readDay(/** @type {Data} */ data, /** @type {number} */ now) {
  const { from, to } = dayOf(now);
  const [events, tasks, messages] = await Promise.all([
    readPart(data, "event", {
      where: [
        { field: "start", op: "lt", value: iso(to) },
        { field: "end", op: "gt", value: iso(from) },
      ],
      sort: [{ field: "start", dir: "asc" }],
    }),
    readPart(data, "task", {
      where: [
        { field: "status", op: "eq", value: "open" },
        { field: "due", op: "lt", value: iso(to) },
      ],
      sort: [{ field: "due", dir: "asc" }],
    }),
    readPart(data, "message", {
      where: [{ field: "unread", op: "eq", value: true }],
      sort: [{ field: "receivedAt", dir: "desc" }],
    }),
  ]);
  /** @type {Day} */
  const day = {
    from,
    to,
    events: {
      ...events,
      items: /** @type {EventItem[]} */ (events.items),
      clashes: clashesOf(/** @type {EventItem[]} */ (events.items)),
    },
    tasks: { ...tasks, items: /** @type {TaskItem[]} */ (tasks.items) },
    messages: {
      ...messages,
      items: /** @type {MessageItem[]} */ (messages.items),
      count: messages.items.length,
    },
  };
  return day;
}

/** The words of the place each source is, in the order the card names them. */
export function sourcesOf(/** @type {Day} */ day) {
  /** @type {string[]} */
  const keys = [];
  for (const connector of day.events.connectors)
    keys.push(connector === "desk.calendar" ? "source.mac-calendar" : "source.calendar");
  for (const connector of day.tasks.connectors)
    keys.push(connector === "desk.reminders" ? "source.reminders" : "source.tasks");
  if (day.messages.connectors.length > 0) keys.push("source.messages");
  return [...new Set(keys)];
}

/** Whether a time is not midnight, so it says an hour and not just a day. */
const hasHour = (/** @type {number} */ ms) => {
  const d = new Date(ms);
  return d.getHours() !== 0 || d.getMinutes() !== 0;
};

/** What the card says beside a task: late, due by an hour today, or its list. */
export function dueOf(/** @type {TaskItem} */ task, /** @type {number} */ from) {
  const due = at(task.due);
  if (!Number.isFinite(due)) return { kind: "list", list: task.project ?? "" };
  if (due < from) return { kind: "late" };
  if (hasHour(due)) return { kind: "by", at: due };
  return { kind: "list", list: task.project ?? "" };
}
