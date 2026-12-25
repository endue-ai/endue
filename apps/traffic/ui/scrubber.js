// The last day as a strip of activity under the globe: dragging shows a minute of the journal on the
// globe and in the list; Play steps through the minutes at 1×, 5×, 15× or 60× on the clock and stops
// at now, where the live view is back.
import { write } from "./dom.js";
import { MINUTE } from "./journal-lines.js";

/** Minutes the strip holds: a day. */
export const SPAN = 24 * 60;
export const SPEEDS = [1, 5, 15, 60];

/**
 * @param {{
 *   doc: Document,
 *   view: import("./view.js").View,
 *   app: Pick<ReturnType<typeof import("./app.js").createTraffic>, "lines">,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 *   clock: import("./sampler.js").Clock,
 *   graphics: import("./draw.js").Graphics,
 * }} deps
 */
export function mountScrubber({ doc, view, app, say, clock, graphics }) {
  const { t } = say;
  const find = (/** @type {string} */ selector) =>
    /** @type {HTMLElement} */ (doc.querySelector(selector));
  const range = /** @type {HTMLInputElement} */ (find("#scrub"));
  const play = /** @type {HTMLButtonElement} */ (find("#play"));
  const strip = /** @type {HTMLCanvasElement} */ (find("#strip"));
  const ctx = graphics.context(strip, "2d");
  let speed = 1;
  /** @type {unknown} */
  let timer;
  let drawnFor = "";
  /** The minute play stops at. */
  let end = 0;

  const nowMinute = () => Math.floor(clock.now() / MINUTE) * MINUTE;
  /** The minute a value of the range stands for, or null for now. */
  const minuteOf = (/** @type {number} */ value) =>
    value >= SPAN ? null : nowMinute() - (SPAN - value) * MINUTE;

  function stop() {
    if (timer !== undefined) clock.clearTimeout(timer);
    timer = undefined;
    play.setAttribute("aria-pressed", "false");
    write(play, t("scrub.play"));
  }

  /** Show a minute, or now. @param {number | null} minute */
  function go(minute) {
    const at = minute === null || minute >= nowMinute() ? null : minute;
    if (at === null) stop();
    if (view.state.at !== at) view.set({ at });
    show();
  }

  function step() {
    timer = undefined;
    const at = view.state.at;
    // Play ends at the minute that was now when it began, and the live view is back.
    if (at === null || at + MINUTE >= end) return go(null);
    go(at + MINUTE);
    timer = clock.setTimeout(step, MINUTE / speed);
  }

  /** The activity of each minute of the day, as bars. */
  function drawStrip() {
    const end = nowMinute();
    const key = `${end} ${strip.clientWidth}`;
    if (!ctx || drawnFor === key) return;
    drawnFor = key;
    const bytes = new Float64Array(SPAN);
    for (const line of app.lines(end - SPAN * MINUTE, end + MINUTE)) {
      const at = Math.floor((Date.parse(line.minute) - (end - SPAN * MINUTE)) / MINUTE);
      if (at >= 0 && at < SPAN)
        bytes[at] = (bytes[at] ?? 0) + (line.bytesIn ?? 0) + (line.bytesOut ?? 0);
    }
    const ratio = doc.defaultView?.devicePixelRatio || 1;
    const [w, hgt] = [
      Math.round((strip.clientWidth || 480) * ratio),
      Math.round((strip.clientHeight || 24) * ratio),
    ];
    [strip.width, strip.height] = [w, hgt];
    ctx.clearRect(0, 0, w, hgt);
    const most = Math.sqrt(Math.max(1, ...bytes));
    ctx.fillStyle =
      doc.defaultView?.getComputedStyle(strip).getPropertyValue("--desk-text-muted").trim() ?? "";
    for (let at = 0; at < SPAN; at++) {
      const tall = (Math.sqrt(bytes[at] ?? 0) / most) * hgt;
      if (tall > 0) ctx.fillRect((at / SPAN) * w, hgt - tall, Math.max(1, w / SPAN), tall);
    }
  }

  function show() {
    const at = view.state.at;
    range.value = String(at === null ? SPAN : Math.max(0, SPAN - (nowMinute() - at) / MINUTE));
    const said = at === null ? t("scrub.live") : t("scrub.at", { at: say.when(at) });
    write(find("#scrub-said"), said);
    range.setAttribute("aria-valuetext", said);
    for (const chip of doc.querySelectorAll("[data-speed]")) {
      const times = Number(/** @type {HTMLElement} */ (chip).dataset.speed);
      write(chip, t("scrub.times", { times }));
      chip.setAttribute("aria-pressed", String(times === speed));
    }
    drawStrip();
  }

  range.addEventListener("input", () => go(minuteOf(Number(range.value))));
  play.addEventListener("click", () => {
    if (timer !== undefined) return stop();
    if (view.state.at === null) {
      // From the oldest minute the journal holds in the day.
      const lines = app.lines(nowMinute() - SPAN * MINUTE, nowMinute());
      const first = Math.min(...lines.map((line) => Date.parse(line.minute)));
      if (!Number.isFinite(first)) return;
      go(first);
    }
    end = nowMinute();
    play.setAttribute("aria-pressed", "true");
    write(play, t("scrub.pause"));
    timer = clock.setTimeout(step, MINUTE / speed);
  });
  for (const chip of doc.querySelectorAll("[data-speed]"))
    chip.addEventListener("click", () => {
      speed = Number(/** @type {HTMLElement} */ (chip).dataset.speed) || 1;
      if (timer !== undefined) {
        clock.clearTimeout(timer);
        timer = clock.setTimeout(step, MINUTE / speed);
      }
      show();
    });

  stop();
  return {
    show,
    restyle() {
      write(play, t(timer === undefined ? "scrub.play" : "scrub.pause"));
      show();
    },
    close: stop,
  };
}
