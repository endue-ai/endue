// When samples are taken: in sight, each `pace()` after the one before started; out of sight, every 15
// seconds while something is watched for, and never otherwise. One sample at a time. A sample asked for
// by name is taken out of sight too.

/** How often a page out of sight looks, when something is watched for. */
const WATCH_MS = 15_000;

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
 *   watching: () => boolean,
 *   pace: () => number,
 *   take: (signal: AbortSignal) => Promise<boolean>,
 * }} deps `take` takes one sample and never rejects; false is one that was given up. Call `plan` when
 *   what `watching`, `wanted` or `pace` answers is another.
 */
export function createSampler({ clock, page, wanted, watching, pace, take }) {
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
    if (!on || running || (page.hidden() && !watching()) || !wanted()) return;
    const every = page.hidden() ? WATCH_MS : pace();
    // Never longer than one wait, also when the computer's clock was set back.
    const wait = Math.min(started + every - clock.now(), every);
    if (wait > 0) timer = clock.setTimeout(plan, wait);
    else void run();
  }

  /** Out of sight with nothing to watch for: give up the sample that runs, unless someone waits. */
  function rest() {
    if (!watching()) {
      if (running && !asked) stop.abort();
      started = Number.NEGATIVE_INFINITY;
    }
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
