/**
 * The follow-up window (ADR 0601): where her name opens her ear, a line that ran keeps it
 * open this many seconds, so the next line needs no name. The length is `desk.eris.follow-up`;
 * her ring shows the time left while the window waits for a first word.
 */

export const FOLLOW_UP_SETTING = "desk.eris.follow-up";
/** Seconds, when the setting says nothing usable. */
export const FOLLOW_UP_DEFAULT = 8;
/** The longest window, in seconds. */
export const FOLLOW_UP_MAX = 15;

/** The window's length in seconds from the setting's value; 0 is off. */
export function followUpOf(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return FOLLOW_UP_DEFAULT;
  return Math.min(FOLLOW_UP_MAX, Math.max(0, Math.round(value)));
}

/** Show the share of the window left (1 to 0) on her figure; null hides it. Returns `left`. */
export function showFollow(el: HTMLElement, left: number | null): number | null {
  if (left === null) {
    if (!el.hasAttribute("data-follow")) return left;
    el.removeAttribute("data-follow");
    el.style.removeProperty("--eris-follow");
    return left;
  }
  el.setAttribute("data-follow", "");
  el.style.setProperty("--eris-follow", left.toFixed(3));
  return left;
}
