// Having an app in front (ADR 0976, ADR 0985): what goes to the keyboard, or to a place on the screen,
// reaches the app that is there. One that is behind comes forward first, and is waited for.
import { frontOf } from "./where.js";

/** @typedef {import("./looking.js").Desk} Desk */
/** @typedef {import("./views.js").Invocation} Invocation */
/**
 * @typedef {Pick<Desk, "see" | "running" | "now"> & { app(wanted: unknown): Promise<any>,
 *   pause?: (ms: number) => Promise<unknown> }} Apps `app` is a running app by what she calls it
 */

/** How long an app may take to open, and how often that is looked at, in milliseconds. */
const OPENS = { all: 10_000, every: 150 };

export const sleep = (/** @type {number} */ ms) => new Promise((done) => setTimeout(done, ms));

/**
 * @param {Apps} desk
 * @param {(pid: number, invocation: Invocation) => Promise<unknown>} activate brings an app forward
 */
export function forwarding({ see, app: appOf, running, now = Date.now, pause = sleep }, activate) {
  /** Wait until the app `wanted` is in front and shows a window. */
  const opened = async (/** @type {string} */ wanted) => {
    const start = now();
    for (;;) {
      const app = await appOf(wanted);
      const { windows } = await see("computer.windows").catch(() => ({ windows: [] }));
      if ((app?.active && frontOf(windows, app.pid)) || now() - start >= OPENS.all) return;
      await pause(OPENS.every);
    }
  };

  /** Have the running `app` in front; answers the one it took the front from, if it did. */
  const forward = async (/** @type {any} */ app, /** @type {Invocation} */ invocation) => {
    if (!app || app.active) return undefined;
    const front = (await running()).find((a) => a.active);
    await activate(app.pid, invocation);
    await opened(String(app.pid));
    return front;
  };

  return { opened, forward };
}
