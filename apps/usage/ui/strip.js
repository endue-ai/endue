// The strip: a further window of Usage's own page (ADR 0441) that the main page opens, floats and pins
// above the other windows, as the Local models dock does (ADR 0531, the answer on #860). It opens
// only by its command or its setting. The main page tells the new page, over a channel of the app's
// origin, that it is the strip; the strip reads the limits itself.

export const CHANNEL = "endue.usage";
/** How long a further page waits to hear that it is the strip. */
export const WAIT_MS = 2000;
/** The strip's width, and its height for each account, with the desk's title bar (36) and border. */
const WIDTH = 300;
const HEAD = 38;
const ROW = 44;
/** The desk's smallest window. */
const SMALLEST = { w: 240, h: 160 };

/**
 * @typedef {{ post(message: unknown): void, close(): void, listen(fn: (data: any) => void): void }} Channel
 * @typedef {(id: string, args?: Record<string, unknown>) => Promise<any>} Run
 */

/** The app's channel, or one that carries nothing where the page has none. @returns {Channel} */
export function channelOf() {
  const Make = globalThis.BroadcastChannel;
  if (!Make) return { post() {}, close() {}, listen() {} };
  const channel = new Make(CHANNEL);
  return {
    post: (message) => channel.postMessage(message),
    close: () => channel.close(),
    listen(fn) {
      channel.onmessage = (event) => fn(event.data);
    },
  };
}

/** The strip's size for `rows` accounts. @param {number} rows */
export const sizeFor = (rows) => ({
  w: Math.max(SMALLEST.w, WIDTH),
  h: Math.max(SMALLEST.h, HEAD + Math.max(1, rows) * ROW + 16),
});

/**
 * Whether this page is the strip: the app's first window never is; a further one is when the main
 * page says so within a moment of its start.
 * @param {{ appId: string, instance: string, channel: Channel, clock: { setTimeout(fn: () => void, ms: number): any } }} o
 * @returns {Promise<boolean>}
 */
export function isStrip({ appId, instance, channel, clock }) {
  if (!instance || instance === appId) return Promise.resolve(false);
  return new Promise((resolve) => {
    channel.listen((data) => {
      if (data?.strip === instance) resolve(true);
    });
    channel.post({ ask: instance });
    clock.setTimeout(() => resolve(false), WAIT_MS);
  });
}

/**
 * The strip's window, from the main page.
 * @param {{ appId: string, run: Run, channel: Channel, kept: { get(): string | undefined, set(key: string | undefined): void } }} o
 *   `kept` holds the strip's window key across reloads of the main page
 */
export function createStrip({ appId, run, channel, kept }) {
  /** @type {Promise<unknown>} */
  let queue = Promise.resolve();
  channel.listen((data) => {
    const key = kept.get();
    if (key && data?.ask === key) channel.post({ strip: key });
  });

  /** The strip's window as the desk lists it now, if it is there. */
  async function listed() {
    const key = kept.get();
    if (!key) return undefined;
    const desk = await run("desk.windows.list").catch(() => undefined);
    return (desk?.windows ?? []).find((/** @type {{ id: string }} */ one) => one.id === key);
  }

  /** @param {number} rows */
  async function open(rows) {
    const answer = await run("desk.apps.open", { app: appId, another: true });
    const key = typeof answer?.window === "string" ? answer.window : undefined;
    if (!key) throw new Error("The desk opened no window for the strip");
    kept.set(key);
    channel.post({ strip: key });
    await run("desk.windows.float", { window: key, floating: true });
    await run("desk.windows.pin", { window: key, pinned: true });
    await run("desk.windows.resize", { window: key, ...sizeFor(rows) });
  }

  async function close() {
    const shown = await listed();
    if (shown) await run("desk.windows.close", { window: shown.id });
    kept.set(undefined);
  }

  /** One change at a time, in the order asked. @template T @param {() => Promise<T>} step @returns {Promise<T>} */
  const inTurn = (step) => {
    const next = queue.then(step, step);
    queue = next.catch(() => {});
    return next;
  };

  return {
    /** Open it, or close it when it is open; whether it is open now. @param {number} rows */
    toggle: (rows) =>
      inTurn(async () => {
        if (await listed()) {
          await close();
          return { open: false };
        }
        await open(rows);
        return { open: true };
      }),
    /** Open it unless it is open. @param {number} rows */
    show: (rows) => inTurn(async () => ((await listed()) ? undefined : open(rows))),
    /** Close it if it is open. */
    hide: () => inTurn(async () => ((await listed()) ? close() : undefined)),
    /** Fit it to `rows` accounts, if it is open. @param {number} rows */
    fit: (rows) =>
      inTurn(async () => {
        const key = kept.get();
        if (key)
          await run("desk.windows.resize", { window: key, ...sizeFor(rows) }).catch(() => {});
      }),
  };
}
