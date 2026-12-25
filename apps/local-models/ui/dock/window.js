// The dock's window, from the main page: a further window of the app (desk.apps.open with
// another), floated above the canvas and pinned there, sized to its rows and put back where the
// person last left it. The desk itself is not changed (ADR 0531). With dock-auto on, it opens when
// a model loads and closes a minute after the last one unloads.
/** The dock window's width, in CSS pixels. */
export const WIDTH = 300;
/** What the desk draws round a page: a border of 1 and a 36 tall title bar (crates/desk-wm host). */
export const CHROME = { w: 2, h: 38 };
/** A first guess at the page's header and at a row, until the dock's page measures its own. */
const HEAD = 36;
const ROW = 96;
/** The desk's smallest window (crates/desk-wm/src/geometry.rs). */
export const SMALLEST = { w: 240, h: 160 };
/** Rows shown before the list scrolls. */
export const MOST_ROWS = 5;
/** After the last model unloads, dock-auto closes the dock this long after. */
export const AUTO_CLOSE_MS = 60_000;

/** The window round a page `height` tall, never under the desk's smallest. @param {number} height */
export const frameFor = (height) => ({
  w: Math.max(SMALLEST.w, WIDTH),
  h: Math.max(SMALLEST.h, Math.ceil(height) + CHROME.h),
});

/** The dock's size for `rows` loaded models, before its page has measured them. @param {number} rows */
export const sizeFor = (rows) => frameFor(HEAD + Math.min(MOST_ROWS, Math.max(1, rows)) * ROW);

/**
 * @typedef {(name: string, args?: Record<string, unknown>) => Promise<any>} Run
 * @typedef {import("./which.js").Kept} Kept
 */

/**
 * @param {{
 *   appId: string,
 *   run: Run,
 *   read: () => Promise<Kept | undefined>,
 *   write: (kept: Kept) => Promise<unknown>,
 *   tell: (key: string) => void,
 *   clock: { now(): number },
 * }} o `tell` says to the new page that it is the dock.
 */
export function createDockWindow({ appId, run, read, write, tell, clock }) {
  /** @type {string | undefined} */
  let key;
  /** @type {Promise<unknown>} */
  let queue = Promise.resolve();

  /** The dock's window as the desk lists it now, if it is still there. */
  async function listed() {
    if (!key) return undefined;
    const desk = await run("desk.windows.list").catch(() => undefined);
    return (desk?.windows ?? []).find((/** @type {{ id: string }} */ w) => w.id === key);
  }

  /** @param {number} rows */
  async function open(rows) {
    const kept = (await read().catch(() => undefined)) ?? {};
    await write({ ...kept, opening: clock.now() });
    const answer = await run("desk.apps.open", { app: appId, another: true });
    const opened = typeof answer?.window === "string" ? answer.window : undefined;
    if (!opened) throw new Error("The desk opened no window for the dock");
    key = opened;
    await write({ ...kept, instance: opened, opening: undefined });
    tell(opened);
    await run("desk.windows.float", { window: opened, floating: true });
    await run("desk.windows.pin", { window: opened, pinned: true });
    await run("desk.windows.resize", { window: opened, ...sizeFor(rows) });
    if (kept.place) await run("desk.windows.move", { window: opened, ...kept.place });
  }

  async function close() {
    const shown = await listed();
    const kept = (await read().catch(() => undefined)) ?? {};
    const place = shown ? { x: shown.x, y: shown.y } : kept.place;
    await write({ ...(place ? { place } : {}) });
    if (shown) await run("desk.windows.close", { window: shown.id });
    key = undefined;
  }

  /** One change at a time, in the order asked. @template T @param {() => Promise<T>} step @returns {Promise<T>} */
  const inTurn = (step) => {
    const next = queue.then(step, step);
    queue = next.catch(() => {});
    return next;
  };

  return {
    /** Open it, or close it when it is open; answers whether it is open now. @param {number} [rows] */
    toggle: (rows = 1) =>
      inTurn(async () => {
        if (await listed()) {
          await close();
          return { open: false };
        }
        await open(rows);
        return { open: true };
      }),
    /** Open it unless it is open. @param {number} [rows] */
    show: (rows = 1) => inTurn(async () => ((await listed()) ? undefined : open(rows))),
    /** Close it if it is open. */
    hide: () => inTurn(async () => ((await listed()) ? close() : undefined)),
    /** The dock's window key while it is open. */
    key: () => key,
  };
}

/**
 * dock-auto: open the dock on the first load, close it a minute after the last unload, and leave
 * it alone while the setting is off.
 * @param {{
 *   on: () => boolean,
 *   dock: Pick<ReturnType<typeof createDockWindow>, "show" | "hide">,
 *   clock: { setTimeout(fn: () => void, ms: number): any, clearTimeout(id: any): void },
 * }} o
 */
export function createDockAuto({ on, dock, clock }) {
  let loaded = 0;
  /** @type {any} */
  let closing;
  const stop = () => {
    if (closing !== undefined) clock.clearTimeout(closing);
    closing = undefined;
  };
  return {
    /** The number of models loaded now. @param {number} count */
    loaded(count) {
      const was = loaded;
      loaded = count;
      if (!on()) return stop();
      if (count > 0) {
        // A load within the minute after the last unload keeps the dock that is still open.
        const waiting = closing !== undefined;
        stop();
        if (was === 0 && !waiting) void dock.show(count).catch(() => {});
      } else if (was > 0 && closing === undefined)
        closing = clock.setTimeout(() => {
          closing = undefined;
          if (loaded === 0 && on()) void dock.hide().catch(() => {});
        }, AUTO_CLOSE_MS);
    },
    close: stop,
  };
}
