/**
 * The desk opens from Eris's island (ADR 0832). A press on her over another app brings the desk
 * forward, and the shell says where she stood, in this page's own pixels (`eris://hud`, act
 * `open`). The desk's chrome then comes out from there once: every part `away.ts` knows (the bars,
 * the rail, the desktops, Eris herself, the talk pill) starts at her place, small and clear, and
 * goes to its own, the nearest first. What is out of sight past an edge stays there. The motion is
 * CSS's (`bloom.css`), from the theme's times: reduced motion leaves every part where it is. It
 * runs because of the person's press and never on its own; the windows are the compositor's and
 * show at once.
 */
import type { HudHost } from "../eris/hud";
import { PARTS } from "./away";
import { listen } from "./dom";

type Point = { x: number; y: number };

/** The keyframes' name in `bloom.css`. */
export const BLOOM = "desk-bloom";
/** When a part that never drew its motion (hidden, or the page not drawn) is let go. */
export const LET_GO_MS = 2000;

const PROPS = ["--bloom-x", "--bloom-y", "--bloom-n"] as const;

/** Whether `p` is a place in the page: two finite numbers. */
const placeOf = (p: Partial<Point> | undefined): p is Point =>
  Number.isFinite(p?.x) && Number.isFinite(p?.y);

/**
 * Send the desk's chrome in `root` out from `from`, or from the top centre of the page when the
 * shell named no place. Answers how to end it early.
 */
export function bloom(root: HTMLElement, from?: Partial<Point>): () => void {
  const win = root.ownerDocument.defaultView ?? window;
  const at = placeOf(from) ? from : { x: win.innerWidth / 2, y: 0 };
  const parts = PARTS.flatMap(([selector]) => {
    const el = root.querySelector<HTMLElement>(selector);
    if (!el || el.classList.contains("is-out")) return [];
    const box = el.getBoundingClientRect();
    return [{ el, x: at.x - (box.left + box.width / 2), y: at.y - (box.top + box.height / 2) }];
  }).sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));

  const offs: Array<() => void> = [];
  const letGo = (el: HTMLElement) => {
    delete el.dataset.bloom;
    for (const name of PROPS) el.style.removeProperty(name);
  };
  for (const [n, { el, x, y }] of parts.entries()) {
    el.style.setProperty("--bloom-x", `${Math.round(x)}px`);
    el.style.setProperty("--bloom-y", `${Math.round(y)}px`);
    el.style.setProperty("--bloom-n", String(n));
    el.dataset.bloom = "";
    offs.push(
      listen(el, "animationend", (event) => {
        const ended = event as AnimationEvent;
        if (ended.target === el && ended.animationName === BLOOM) letGo(el);
      }),
    );
  }
  const end = () => {
    win.clearTimeout(timer);
    for (const off of offs) off();
    for (const { el } of parts) letGo(el);
  };
  const timer = win.setTimeout(end, LET_GO_MS);
  return end;
}

/** Open the desk from her island each time the person presses her there, unless motion is reduced. */
export function mountBloom(
  root: HTMLElement,
  host: HudHost | undefined,
  reduced: () => boolean,
): () => void {
  if (!host) return () => {};
  let end = () => {};
  const off = host.acts((act) => {
    if (act.act !== "open") return;
    end();
    end = reduced() ? () => {} : bloom(root, act.from);
  });
  return () => {
    off();
    end();
  };
}
