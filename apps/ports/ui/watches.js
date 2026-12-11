// What Ports watches: a list in the app's settings (`endue.ports.watches`), each watch with its
// condition and whether it is on. Three are offered at first run, all off; a port's or a project's
// watch is added from its row. Every change writes the whole list back.

/**
 * @typedef {{ id: string, kind: "port" | "network" | "left" | "project", on: boolean,
 *   port?: number, project?: string, minutes?: number, megabytes?: number }} Watch
 */

/** The watches that need no subject, offered at first run: the manifest's default holds the same. */
export const OFFERED = Object.freeze([
  { id: "network", kind: "network", on: false },
  { id: "left-age", kind: "left", minutes: 30, on: false },
  { id: "left-memory", kind: "left", megabytes: 500, on: false },
]);

const MAX_PORT = 65_535;
const whole = (/** @type {unknown} */ value, /** @type {number} */ max) =>
  Number.isInteger(value) && Number(value) >= 1 && Number(value) <= max;

/** Whether a value is a watch Ports can keep. @param {any} one @returns {one is Watch} */
function valid(one) {
  if (!one || typeof one !== "object" || typeof one.id !== "string" || one.id === "") return false;
  if (typeof one.on !== "boolean") return false;
  if (one.kind === "network") return true;
  if (one.kind === "port") return whole(one.port, MAX_PORT);
  if (one.kind === "project") return typeof one.project === "string" && one.project !== "";
  if (one.kind !== "left") return false;
  const minutes = one.minutes === undefined || whole(one.minutes, 10_080);
  const megabytes = one.megabytes === undefined || whole(one.megabytes, 1_048_576);
  return minutes && megabytes && (one.minutes !== undefined || one.megabytes !== undefined);
}

/** The watches a setting holds; one never set is the offered three. @param {unknown} value */
export const watchesOf = (value) =>
  Array.isArray(value) ? value.filter(valid) : OFFERED.map((one) => ({ ...one }));

/**
 * @param {{ settings: { set(key: string, value: unknown): Promise<void> | void },
 *   tell: () => void, log: (level: string, message: string, fields?: object) => void }} deps
 */
export function createWatches({ settings, tell, log }) {
  /** @type {Watch[]} */
  let list = watchesOf(undefined);

  /** Keep a new list, and write it back. @param {Watch[]} next */
  function write(next) {
    list = next;
    tell();
    return Promise.resolve(settings.set("watches", list)).catch((error) =>
      log("warn", "could not keep the watches", { why: String(error) }),
    );
  }

  return {
    /** @returns {Watch[]} */
    list: () => list,
    /** Whether any watch is on. */
    on: () => list.some(({ on }) => on),
    /** The setting as it was read or changed elsewhere. @param {unknown} value */
    load(value) {
      list = watchesOf(value);
      tell();
    },
    /** Turn one on or off. @param {string} id @param {boolean} on */
    turn: (id, on) => write(list.map((one) => (one.id === id ? { ...one, on } : one))),
    /** Watch a row's port or project, or turn that watch on again. @param {Omit<Watch, "id" | "on">} what */
    add(what) {
      const id = what.kind === "port" ? `port-${what.port}` : `project-${what.project}`;
      const one = /** @type {Watch} */ ({ id, ...what, on: true });
      if (!valid(one)) return Promise.resolve();
      const there = list.some((watch) => watch.id === id);
      return write(there ? list.map((watch) => (watch.id === id ? one : watch)) : [...list, one]);
    },
    /** Remove one the person added; the offered ones stay. @param {string} id */
    remove(id) {
      if (OFFERED.some((one) => one.id === id)) return Promise.resolve();
      return write(list.filter((one) => one.id !== id));
    },
  };
}
