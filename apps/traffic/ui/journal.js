// The journal of the last hours: kept in memory, and under ~/.endue/traffic/journal so that it outlasts
// the page. It holds at most 20 MiB and as many hours as the person keeps; the oldest hours go first.
import { createFiles } from "./journal-files.js";
import {
  createMinute,
  createTotals,
  HOUR,
  hourOf,
  MINUTE,
  minuteOf,
  parseLines,
  timeOf,
} from "./journal-lines.js";

export const CAP = 20 * 1024 * 1024;
const KEEP = 24;

/** @typedef {import("./journal-lines.js").Line} Line */
/** @typedef {import("./journal-lines.js").Destination} Destination */
/** An hour: how many bytes it has or will have on disk, its lines, and those not written yet. */
/** @typedef {{ size: number, lines: Line[], unsaved: Line[] }} Hour */

/** How many hours `endue.traffic.keep` keeps. */
export const hoursOf = (/** @type {unknown} */ value) =>
  Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 168 ? Number(value) : KEEP;

const written = (/** @type {Line[]} */ lines) =>
  lines.map((line) => JSON.stringify(line)).join("\n");
/** The bytes of some lines in a file, with the break before them. */
const sizeOf = (/** @type {Line[]} */ lines) =>
  lines.length === 0 ? 0 : new TextEncoder().encode(written(lines)).length + 1;

/**
 * @param {{
 *   bridge: { call(method: string, params: any): Promise<any> },
 *   clock: Pick<import("./sampler.js").Clock, "now">,
 *   keep: () => number,
 *   log: (level: string, message: string, fields?: object) => void,
 * }} deps `keep` is how many hours are kept
 */
export function createJournal({ bridge, clock, keep, log }) {
  const files = createFiles(bridge);
  /** @type {Map<string, Hour>} */
  const hours = new Map();
  let totals = createTotals();
  /** The minute that goes on. @type {ReturnType<typeof createMinute> | undefined} */
  let open;
  let loaded = false;
  /** What went wrong with the files. @type {"unreadable" | "partly" | "unwritten" | "stuck" | null} */
  let trouble = null;
  /** The files are read and written one after another. @type {Promise<unknown>} */
  let queue = Promise.resolve();

  /** @template T @param {() => Promise<T>} job @returns {Promise<T>} */
  function next(job) {
    const done = queue.then(job);
    queue = done.catch(() => {});
    return done;
  }

  const oldest = () => [...hours.keys()].sort();
  const size = () => [...hours.values()].reduce((sum, one) => sum + one.size, 0);

  function hourAt(/** @type {string} */ key) {
    /** @type {Hour} */
    const hour = hours.get(key) ?? { size: 0, lines: [], unsaved: [] };
    hours.set(key, hour);
    return hour;
  }

  function recount() {
    totals = createTotals();
    for (const { lines } of hours.values()) for (const line of lines) totals.add(line);
  }

  function failed(/** @type {NonNullable<typeof trouble>} */ kind, /** @type {unknown} */ error) {
    if (trouble !== kind) log("warn", `the journal is ${kind}`, { why: String(error) });
    trouble = kind;
  }

  /** Put what the open minute holds with its hour's lines, to be written. */
  function settle() {
    const lines = open?.take() ?? [];
    if (!open || lines.length === 0) return;
    const hour = hourAt(hourOf(open.minute));
    hour.lines.push(...lines);
    hour.unsaved.push(...lines);
    hour.size += sizeOf(lines);
    for (const line of lines) totals.add(line);
  }

  /** Drop the hours that are too old, then the oldest until the rest fit. */
  async function prune() {
    const before = hours.size;
    for (const key of oldest()) {
      const old = timeOf(key) + HOUR <= clock.now() - keep() * HOUR;
      if (!old && size() <= CAP) break;
      try {
        await files.drop(key);
      } catch (error) {
        failed("stuck", error);
        break;
      }
      hours.delete(key);
    }
    if (hours.size < before) recount();
  }

  async function load() {
    if (loaded) return true;
    let found;
    try {
      found = await files.list();
    } catch (error) {
      failed("unreadable", error);
      return false;
    }
    loaded = true;
    trouble = null;
    for (const { hour, size } of found) hourAt(hour).size += size;
    await prune();
    for (const key of found.map(({ hour }) => hour).sort()) {
      const hour = hours.get(key);
      if (!hour) continue;
      try {
        const lines = parseLines(await files.read(key));
        hour.lines = [...lines, ...hour.lines];
        for (const line of lines) totals.add(line);
      } catch (error) {
        failed("partly", error);
      }
    }
    return true;
  }

  async function save() {
    if (!(await load())) return;
    if (trouble === "unwritten" || trouble === "stuck") trouble = null;
    await prune();
    if (size() > CAP) return;
    for (const [key, hour] of hours) {
      const lines = hour.unsaved;
      if (lines.length === 0) continue;
      hour.unsaved = [];
      try {
        await files.append(key, written(lines));
      } catch (error) {
        hour.unsaved = [...lines, ...hour.unsaved];
        return failed("unwritten", error);
      }
    }
  }

  /** What the lines come to, all of them or since a time, with the open minute so far. */
  function sum(/** @type {number | undefined} */ since) {
    const whole = since === undefined;
    const kept = whole ? [] : [...hours.values()].flatMap(({ lines }) => lines);
    const sums = createTotals(whole ? totals : undefined);
    for (const line of [...kept, ...(open?.lines() ?? [])])
      if (whole || Date.parse(line.minute) + MINUTE > since) sums.add(line);
    return sums;
  }

  return {
    /** Read what was kept; again when it could not be. */
    load: () => next(load),
    /** What is wrong with the files, or null. */
    trouble: () => trouble,
    /** Take a look in. Whether a minute ended with it, and is to be saved. @param {import("./model.js").Look} look */
    add(look) {
      const minute = minuteOf(look.at);
      const ended = open !== undefined && open.minute !== minute;
      if (ended) settle();
      if (open?.minute !== minute) open = createMinute(minute);
      open.add(look);
      return ended;
    },
    /** Write what is not written yet, the open minute so far included. */
    save() {
      settle();
      return next(save);
    },
    /** Move every hour to the Trash and forget it; whether there was one. */
    clear: () =>
      next(async () => {
        const moved = await files.clear();
        hours.clear();
        open = undefined;
        totals = createTotals();
        loaded = true;
        trouble = null;
        return moved;
      }),
    /**
     * The destinations, each with its totals.
     * @param {number} [since] only what the minutes from this time on hold
     * @returns {Destination[]}
     */
    destinations: (since) => [...sum(since).places.values()],
    /**
     * The destinations' lines of the minutes from `from` up to `to`, the open minute's so far with them.
     * @param {number} from @param {number} to @returns {import("./journal-lines.js").Place[]}
     */
    lines(from, to) {
      /** @type {import("./journal-lines.js").Place[]} */
      const out = [];
      const take = (/** @type {Line[]} */ lines) => {
        for (const line of lines) {
          if ("zone" in line) continue;
          const at = Date.parse(line.minute);
          if (at >= from && at < to) out.push(line);
        }
      };
      for (const [key, hour] of hours)
        if (timeOf(key) + HOUR > from && timeOf(key) < to) take(hour.lines);
      take(open?.lines() ?? []);
      return out;
    },
    /** When it last was not looking, between two minutes it looked in. */
    gap() {
      const minutes = [...sum(undefined).minutes].sort((a, b) => b - a);
      const at = minutes.findIndex((minute, one) => minute - (minutes[one + 1] ?? minute) > MINUTE);
      return at < 0 ? undefined : { from: (minutes[at + 1] ?? 0) + MINUTE, to: minutes[at] ?? 0 };
    },
  };
}
