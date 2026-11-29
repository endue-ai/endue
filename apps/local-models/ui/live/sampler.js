// When samples are taken: while something is wanted and the page is in sight, each `pace()` after the
// one before started and never before it ended. Otherwise there is no timer, no program and no
// request. A sample asked for by name is taken out of sight too, one at a time with the rest.

/**
 * @typedef {{ hidden(): boolean, onChange(fn: () => void): () => void }} Page
 * @typedef {import("./reading.js").Clock} Clock
 */

/**
 * The browser's page: out of sight while the desk hides its window, which the desk tells the page's
 * browser.
 * @param {Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">} doc
 * @returns {Page}
 */
export const pageOf = (doc) => ({
  hidden: () => doc.visibilityState === "hidden",
  onChange(fn) {
    doc.addEventListener("visibilitychange", fn);
    return () => doc.removeEventListener("visibilitychange", fn);
  },
});

/**
 * @template T
 * @param {{
 *   clock: Clock,
 *   page: Page,
 *   wanted: () => boolean,
 *   pace: () => number,
 *   take: (signal: AbortSignal) => Promise<T | undefined>,
 * }} deps `take` takes one sample and never rejects; undefined is one that was given up.
 */
export function createSampler({ clock, page, wanted, pace, take }) {
  let on = false;
  let asked = 0;
  let started = Number.NEGATIVE_INFINITY;
  let stop = new AbortController();
  /** @type {Promise<T | undefined> | undefined} */
  let running;
  /** @type {any} */
  let timer;
  /** @type {(() => void) | undefined} */
  let off;

  function run() {
    stop = new AbortController();
    started = clock.now();
    running = take(stop.signal).finally(() => {
      running = undefined;
      plan();
    });
    return running;
  }

  /** Take the next sample when it is due, and none when there is nothing to take. */
  function plan() {
    clock.clearTimeout(timer);
    if (!on || running || page.hidden() || !wanted()) return;
    const wait = started + pace() - clock.now();
    if (wait > 0) timer = clock.setTimeout(plan, wait);
    else void run();
  }

  /** Give up the sample that runs, unless someone waits for it, and take the next at once. */
  function again() {
    if (running && !asked) stop.abort();
    started = Number.NEGATIVE_INFINITY;
    plan();
  }

  return {
    plan,
    busy: () => running !== undefined,
    start() {
      on = true;
      off = page.onChange(() => (page.hidden() ? again() : plan()));
      plan();
    },
    /** Take the next sample at once, after the one that runs. */
    soon() {
      started = Number.NEGATIVE_INFINITY;
      plan();
    },
    /** The sample that runs, or one more. A sample given up meanwhile is taken again, once. */
    async ask() {
      asked += 1;
      try {
        return (await (running ?? run())) ?? (on ? await (running ?? run()) : undefined);
      } finally {
        asked -= 1;
      }
    },
    close() {
      on = false;
      off?.();
      clock.clearTimeout(timer);
      stop.abort();
    },
  };
}
