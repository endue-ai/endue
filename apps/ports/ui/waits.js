// endue.ports.wait: an agent waits for a port to be taken or free. While a wait is open, each second
// the library's one-port reader reads that port alone; a full sample is taken only to name the
// listener in the answer. A wait ends with its answer or its timeout: the bridge does not tell a
// provider when its caller goes away, and `close` is what such a signal would call.

const ALIVE = new AbortController().signal;
const BEAT_MS = 1_000;
const MAX_PORT = 65_535;
const MAX_SECONDS = 120;
const SECONDS = 30;

/**
 * @typedef {{ port: number, state: "taken" | "free", answer: (value: object) => void,
 *   timer: any }} Wait
 */

/**
 * @param {{
 *   clock: import("./sampler.js").Clock,
 *   run: ReturnType<typeof import("./run.js").createRunner>["run"],
 *   reader: { program: string, parse(text: string): Array<{ port: number }> } | undefined,
 *   named: (port: number) => Promise<object | undefined>,
 *   t: (id: string, params?: Record<string, string | number>) => string,
 * }} deps `reader` is the listeners reader, which narrows to one port; `named` takes a sample and
 *   answers the listener on a port
 */
export function createWaits({ clock, run, reader, named, t }) {
  /** @type {Set<Wait>} */
  const open = new Set();
  /** What the last read of each port said. @type {Map<number, boolean>} */
  const held = new Map();
  /** @type {any} */
  let beat;
  /** A read that has not answered yet: the next beat does not start another. */
  let reading = false;

  /** Whether something listens on `port`, or undefined when the reader did not answer. */
  async function taken(/** @type {number} */ port) {
    if (!reader) return undefined;
    try {
      const { text, code } = await run(/** @type {any} */ (reader), { port }, ALIVE);
      if (code === null) return undefined;
      return reader.parse(text).some((one) => one.port === port);
    } catch {
      return undefined;
    }
  }

  /** Read each port that has an open wait, and answer those that came to their state. */
  async function read(/** @type {number[]} */ ports) {
    reading = true;
    for (const port of ports) {
      const now = await taken(port);
      if (now === undefined) continue;
      held.set(port, now);
      for (const one of [...open])
        if (one.port === port && (one.state === "taken") === now) void answer(one, one.state);
    }
    reading = false;
  }

  /** Every second, while a wait is open. */
  function next() {
    if (beat !== undefined || open.size === 0) return;
    beat = clock.setTimeout(() => {
      beat = undefined;
      if (open.size === 0) return;
      next();
      if (!reading) void read([...new Set([...open].map(({ port }) => port))]);
    }, BEAT_MS);
  }

  /** @param {Wait} one */
  function close(one) {
    clock.clearTimeout(one.timer);
    open.delete(one);
    if (open.size > 0) return;
    clock.clearTimeout(beat);
    beat = undefined;
  }

  /** @param {Wait} one @param {"taken" | "free" | "timeout"} state */
  async function answer(one, state) {
    if (!open.has(one)) return;
    close(one);
    const { port } = one;
    const listener = held.get(port) ? await named(port).catch(() => undefined) : undefined;
    one.answer({ state, port, ...(listener ? { listener } : {}) });
  }

  /** The args of a wait, or a sentence that says what is wrong. @param {any} args */
  function argsOf(args) {
    const { port, state, timeoutSeconds = SECONDS } = args ?? {};
    const whole = (/** @type {unknown} */ value, /** @type {number} */ max) =>
      Number.isInteger(value) && Number(value) >= 1 && Number(value) <= max;
    if (!whole(port, MAX_PORT)) throw new Error(t("wrong.number", { min: 1, max: MAX_PORT }));
    if (state !== "taken" && state !== "free") throw new Error(t("wrong.state"));
    if (!whole(timeoutSeconds, MAX_SECONDS))
      throw new Error(t("wrong.number", { min: 1, max: MAX_SECONDS }));
    return { port: Number(port), state, seconds: Number(timeoutSeconds) };
  }

  return {
    /** Answer when the port reaches the state, or with timeout. @param {any} args */
    wait(args) {
      const { port, state, seconds } = argsOf(args);
      return new Promise((resolve) => {
        /** @type {Wait} */
        const one = { port, state, answer: resolve, timer: undefined };
        one.timer = clock.setTimeout(() => void answer(one, "timeout"), seconds * 1000);
        open.add(one);
        void read([port]);
        next();
      });
    },
    close,
    /** How many waits are open. */
    count: () => open.size,
  };
}
