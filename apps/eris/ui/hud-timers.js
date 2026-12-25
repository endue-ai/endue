// Her promises' timers on the island (ADR 0650, `hud.js`): each one's name and time left, counted
// down each second while any runs.
import { leftText } from "./hud-text.js";

/**
 * @typedef {{ label: string, at: number, length: number }} Timer
 * @typedef {(id: string, params?: Record<string, string | number>) => string} Say
 */

/**
 * Draws timers in `list`; none hides it and stops the count.
 * @param {Document} doc
 * @param {HTMLElement} list
 * @param {Say} t
 * @param {() => number} now
 * @param {(ms: number, run: () => void) => () => void} every
 * @returns {(timers: Timer[]) => void}
 */
export function timerList(doc, list, t, now, every) {
  /** @type {Timer[]} */
  let shown = [];
  /** @type {(() => void) | null} */
  let ticking = null;
  const count = () => {
    for (const [i, item] of [...list.children].entries()) {
      const left = item.querySelector(".left");
      const timer = shown[i];
      if (left && timer) left.textContent = leftText(timer.at - now());
    }
  };
  return (timers) => {
    shown = timers;
    list.replaceChildren(
      ...timers.map((timer) => {
        const item = doc.createElement("li");
        const label = doc.createElement("span");
        label.className = "label";
        label.textContent = timer.label;
        const left = doc.createElement("span");
        left.className = "left";
        item.append(label, left);
        return item;
      }),
    );
    list.hidden = timers.length === 0;
    list.setAttribute("aria-label", t("hud.timers"));
    count();
    if (timers.length > 0 && !ticking) ticking = every(1000, count);
    else if (timers.length === 0 && ticking) {
      ticking();
      ticking = null;
    }
  };
}
