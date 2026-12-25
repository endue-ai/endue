// How often a component asks again, and when its subscription ends. No DOM.

/** A component asks again at most this often: a connector's sync changes items for minutes. */
export const REST_MS = 500;
/** A page still here this long after it was asked what to keep stays: the desk waits 2 s. */
export const STAYED_MS = 5_000;

/** `run` at once, then at most once per REST_MS while it keeps being asked for. */
export function paced(/** @type {() => unknown} */ run) {
  let resting = false;
  let again = false;
  const ask = () => {
    again = resting;
    if (resting) return;
    resting = true;
    setTimeout(() => {
      resting = false;
      if (again) ask();
    }, REST_MS);
    run();
  };
  return ask;
}

/**
 * End the live components' subscriptions before the page goes, for the core keeps them; a page that
 * stays takes them up again.
 * @param {Pick<import("@endue-ai/app-sdk").AppSurface, "onUnload">} surface
 * @param {() => Array<import("./components.js").Live>} live
 * @param {(entry: import("./components.js").Live) => unknown} again
 */
export function endWithPage(surface, live, again) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let staying;
  surface.onUnload(() => {
    const ended = live();
    for (const entry of ended) entry.unsubscribe?.();
    clearTimeout(staying);
    staying = setTimeout(() => ended.map(again), STAYED_MS);
  });
}
