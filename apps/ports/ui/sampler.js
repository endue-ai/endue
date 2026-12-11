// When samples are taken: while the page is in sight and there is something to read, each `pace()`
// after the one before started and never before it ended; out of sight, each `away()` while a watch
// is on. Otherwise there is no timer and no program. A sample asked for by name is taken out of
// sight too, one at a time with the rest.

/**
 * @typedef {{ now(): number, setTimeout(fn: () => void, ms: number): any, clearTimeout(id: any): void }} Clock
 * @typedef {{ hidden(): boolean, onChange(fn: () => void): () => void }} Page
 */

/**
 * The browser's page, which the desk tells when its window is out of sight.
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
 * @param {{
 *   clock: Clock,
 *   page: Page,
 *   wanted: () => boolean,
 *   pace: () => number,
 *   watching?: () => boolean,
 *   away?: () => number,
 *   take: (signal: AbortSignal) => Promise<boolean>,
 * }} deps `take` takes one sample and never rejects; false is one that was given up.
 */
export function createSampler(deps) {
  const { clock, page, wanted, pace, take } = deps;
  const { watching = () => false, away = pace } = deps;
  let on = false;
  let asked = 0;
  let started = Number.NEGATIVE_INFINITY;
  let stop = new AbortController();
  /** @type {Promise<boolean> | undefined} */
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
    const hidden = page.hidden();
    if (!on || running || (hidden && !watching()) || !wanted()) return;
    const wait = started + (hidden ? away() : pace()) - clock.now();
    if (wait > 0) timer = clock.setTimeout(plan, wait);
    else void run();
  }

  /** Out of sight: give up the sample that runs, unless someone waits for it or a watch is on. */
  function rest() {
    if (watching()) return plan();
    if (running && !asked) stop.abort();
    started = Number.NEGATIVE_INFINITY;
    plan();
  }

  return {
    plan,
    start() {
      on = true;
      off = page.onChange(() => (page.hidden() ? rest() : plan()));
      plan();
    },
    /** Take the next sample at once, after the one that runs. */
    soon() {
      started = Number.NEGATIVE_INFINITY;
      plan();
    },
    /** The sample that runs, or one more. One given up meanwhile is taken again, once. */
    async ask() {
      asked += 1;
      try {
        if (!(await (running ?? run())) && on) await (running ?? run());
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
