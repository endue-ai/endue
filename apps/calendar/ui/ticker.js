// Redraw at wall-clock minute boundaries while a calendar is shown: the week and the day, whose line
// marks the time, every minute; the month and the agenda when the day changes.
import { MINUTE } from "./ical/values.js";

/**
 * @param {object} host
 * @param {() => number} host.now
 * @param {() => void} host.render
 * @param {() => import("./calendar/layout.js").Mode} host.mode
 * @param {() => number} host.today
 * @param {(run: () => void, ms: number) => unknown} [host.setTimer]
 * @param {(timer: unknown) => void} [host.clearTimer]
 */
export function createTicker(host) {
  const setTimer = host.setTimer ?? ((run, ms) => setTimeout(run, ms));
  const clearTimer = host.clearTimer ?? ((timer) => clearTimeout(/** @type {number} */ (timer)));
  /** @type {unknown} */
  let timer;
  let active = false;
  /** The day at the last tick. */
  let day = 0;
  let stopped = false;

  const schedule = () => {
    const elapsed = ((host.now() % MINUTE) + MINUTE) % MINUTE;
    timer = setTimer(tick, MINUTE - elapsed);
  };
  const tick = () => {
    timer = undefined;
    if (!active || stopped) return;
    const today = host.today();
    if (today !== day || host.mode() === "week" || host.mode() === "day") host.render();
    day = today;
    schedule();
  };
  const stop = () => {
    active = false;
    if (timer !== undefined) clearTimer(timer);
    timer = undefined;
  };
  return {
    show(shown) {
      if (stopped || shown === active) return;
      if (!shown) return stop();
      active = true;
      day = host.today();
      schedule();
    },
    dispose() {
      stopped = true;
      stop();
    },
  };
}
