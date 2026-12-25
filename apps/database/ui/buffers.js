// The app's desk buffers: its consoles, table views, DDL views and the features' panels, which
// of them is on screen (and when each was last), and the desk's side of each (opened under a name,
// shown, closed, closed with its connection, on any of its databases). Every change draws the
// buffer on screen and tells the controller, which keeps what comes back after a restart. A buffer
// drawn is decorated first (its PostgreSQL session's state, PG-02), and one that goes is told (its
// session closes). No DOM.

import { baseOf } from "./databases.js";
import { keyOf } from "./session/owners.js";

/**
 * @typedef {import("./engines/common.js").Connection} Connection
 * @typedef {import("./consoles.js").Console} Console
 * @typedef {{
 *   commands: { run(id: string, args?: unknown): Promise<unknown> },
 *   connection(id: string): Connection | undefined,
 *   settings(): import("./settings.js").Settings,
 *   view: { console(model: Console | null, conn: Connection | null): void, closed?(id: string): void },
 *   changed(): void,
 *   decorate?(model: Console, conn: Connection | null): void,
 *   gone?(target: Console): void,
 * }} Deps
 */

/** @param {Deps} deps */
export function createBuffers(deps) {
  /** @type {Map<string, Console>} */
  const all = new Map();
  /** @type {string | null} */
  let current = null;
  let local = 0;
  /** Counts each show, so a buffer knows when it was on screen last (`used`). */
  let tick = 0;

  /** A draw is due once what is going on now is done. */
  let due = false;

  const shown = () => (current ? (all.get(current) ?? null) : null);
  const decorated = (/** @type {Console | null} */ model) => {
    const conn = model ? (deps.connection(model.connection) ?? null) : null;
    if (model) deps.decorate?.(model, conn);
    return conn;
  };
  const render = () => {
    due = false;
    const model = shown();
    deps.view.console(model, decorated(model));
    deps.changed();
  };
  /** The buffer is gone: it leaves the list, the screen and what the view keeps for it. */
  const forget = (/** @type {string} */ id) => {
    const target = all.get(id);
    if (!target || !all.delete(id)) return false;
    if (current === id) current = null;
    deps.view.closed?.(id);
    deps.gone?.(target);
    return true;
  };

  return {
    render,
    changed: () => deps.changed(),
    /** A session changed (its owner's key, session/owners.js). Its buffer, when it is the one on
     * screen, has the new state now and is drawn with what comes right after it. */
    session(/** @type {string} */ owner) {
      deps.changed();
      const model = shown();
      if (!model || keyOf(model) !== owner) return;
      decorated(model);
      if (due) return;
      due = true;
      setTimeout(() => due && render());
    },
    /** The desk buffer for a name, or a local id when the desk has no buffers. */
    async open(/** @type {string} */ name) {
      const id = await deps.commands.run("desk.buffers.open", { name }).catch(() => undefined);
      return typeof id === "string" ? id : `local-${++local}`;
    },
    /** @returns {Console} */
    made: (
      /** @type {Partial<Console> & Pick<Console, "id" | "kind" | "connection" | "name">} */ fields,
    ) => ({
      text: "",
      table: null,
      execution: null,
      shown: null,
      running: false,
      tab: 0,
      maxRows: deps.settings().maxRows,
      edit: null,
      page: null,
      ...fields,
    }),
    /** Put a buffer on screen, adding it the first time. */
    show(/** @type {Console} */ target) {
      all.set(target.id, target);
      current = target.id;
      target.used = ++tick;
      render();
      return target;
    },
    /** Add a buffer without showing it (one that comes back after a restart). */
    add(/** @type {Console} */ target) {
      all.set(target.id, target);
      return target;
    },
    get: (/** @type {string} */ id) => all.get(id),
    find: (/** @type {(c: Console) => boolean} */ test) => [...all.values()].find(test),
    current: shown,
    list: () => [...all.values()],
    /** The desk shows one of this app's buffers. */
    showId(/** @type {string} */ id) {
      const target = all.get(id);
      if (!target) return false;
      current = id;
      target.used = ++tick;
      render();
      return true;
    },
    /** The desk closed one of this app's buffers. */
    closed(/** @type {string} */ id) {
      if (forget(id)) render();
    },
    /** Close every buffer of a connection, on each of its databases (it was removed). */
    async drop(/** @type {string} */ connection) {
      const of = (/** @type {Console} */ c) => baseOf(c.connection) === connection;
      for (const target of [...all.values()].filter(of)) {
        forget(target.id);
        await deps.commands.run("desk.buffers.close", { id: target.id }).catch(() => {});
      }
      render();
    },
  };
}
