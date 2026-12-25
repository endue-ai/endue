// Her turn in the strip (`hud.js`): while she thinks or works and has nothing yet to read, answer or
// count down, the island does not come down. It grows sideways in the menu bar's strip, out of the
// middle where a notch is, with what she does in her gold, how long she has been at it, and three
// dots that wait with her. So it is for a task of her own at rest too, a line typed to her with
// Listening off among them. Listening, her answer, her choices and the pointer bring it down as one
// shape (ADR 0873). And whatever comes down under the strip comes in one part after another.
import { nowLine } from "./hud-rest.js";
import { leftText } from "./hud-text.js";

/** The rings that stay in the strip while nothing else in the view needs the room under it. */
const BUSY = ["thinking", "working"];

/**
 * @typedef {{ ring: string, state?: string, rest?: boolean, work?: import("./hud-rest.js").Work[], typed?: boolean, line: string, choices?: string[], progress?: { text?: string }, behind?: { text?: string }, timers?: unknown[], marks?: number, subtitles?: unknown }} Turn
 * @typedef {{ box: HTMLElement, what: HTMLElement, since: HTMLElement, busy: HTMLElement }} Parts
 * @typedef {(id: string, params?: Record<string, string | number>) => string} Say
 */

/**
 * Whether she is at something of her own: she thinks or works through a turn and the view has
 * nothing to show under the strip but that she does; or at rest a task of hers goes, which leads
 * what goes on and names no agent. The agents' work alone keeps the island at rest, a dot each.
 * @param {Turn | null} view
 * @returns {boolean}
 */
export function busyOf(view) {
  if (!view || view.typed === true) return false;
  if (view.rest === true) {
    const lead = view.work?.[0];
    return view.ring === "working" && lead !== undefined && !lead.who;
  }
  if (!BUSY.includes(view.ring)) return false;
  return !(
    view.line ||
    (view.choices?.length ?? 0) > 0 ||
    view.progress?.text ||
    view.behind?.text ||
    (view.timers?.length ?? 0) > 0 ||
    (view.marks ?? 0) > 0 ||
    view.subtitles
  );
}

/**
 * Whether the strip says what she is at: she is, and nothing holds the island down.
 * @param {Turn | null} view
 * @param {boolean} over
 * @returns {boolean}
 */
export const liveOf = (view, over) => !over && busyOf(view);

/**
 * Draws her turn in the strip, and counts how long she has been at it each second while it shows.
 * The time goes on while the pointer holds the island down, and starts anew with what she does next.
 * @param {Parts} parts
 * @param {Say} t
 * @param {() => number} now
 * @param {(ms: number, run: () => void) => () => void} every
 * @returns {(view: Turn | null, live: boolean) => void}
 */
export function liveStrip(parts, t, now, every) {
  /** When she began, while she is at it.
   *  @type {number | null} */
  let since = null;
  /** @type {(() => void) | null} */
  let stop = null;
  const tick = () => {
    parts.since.textContent = leftText(Math.floor((now() - (since ?? now())) / 1000) * 1000);
  };
  return (view, live) => {
    parts.box.hidden = !live;
    parts.busy.hidden = !live;
    const begun = since !== null;
    since = busyOf(view) ? (since ?? now()) : null;
    if (!live || !view) {
      stop?.();
      stop = null;
      return;
    }
    // Her task ends a moment before her answer comes, and the line it was asked by stands alone
    // again: what she did last stays rather than change for that moment.
    if (view.rest !== true || view.work?.[0]?.now || !begun || !parts.what.textContent)
      parts.what.textContent = nowLine(view) || view.state || t(`hud.${view.ring}`);
    tick();
    stop ??= every(1000, tick);
  };
}

/**
 * Numbers what shows under the strip, in order, so that each part comes in a moment after the one
 * before it (`hud.css`, `--hud-i`).
 * @param {HTMLElement} body
 */
export function inTurn(body) {
  let i = 0;
  for (const part of body.children) {
    if (part instanceof HTMLElement && !part.hidden) part.style.setProperty("--hud-i", String(i++));
  }
}
