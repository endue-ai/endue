/**
 * The desk opens around Eris (ADR 0832, ADR 0846). A press on her island over another app brings
 * the desk forward, and the shell says where she was drawn there, in this page's own pixels
 * (`eris://hud`, act `open`). She is what arrives: her seat at the desk's top where the edges keep
 * five places (ADR 0841), as it is, with her gold around it a moment longer; else her figure,
 * growing from the island's size to its own. The rest of the desk's chrome, every part `away.ts`
 * knows (the bars, the rail, the desktops, the talk pill), then comes out of her: each starts at
 * her centre on the desk, small and clear, and goes to its own place, the nearest to her first.
 * With her nowhere on the desk the parts come from where she stood instead. What is out of sight
 * past an edge stays there, and a part that is not drawn is no part of it. The motion is CSS's
 * (`bloom.css`), from the theme's times: reduced motion leaves every part where it is. It runs
 * because of the person's press and never on its own; the windows are the compositor's and show
 * at once.
 */
import type { HudHost } from "../eris/hud";
import { PARTS } from "./away";
import { listen } from "./dom";

type Point = { x: number; y: number };

/** The keyframes' name in `bloom.css`. */
export const BLOOM = "desk-bloom";
/** Her seat's last motion there: her gold fading around it, after it has arrived. */
export const GLOW = "desk-bloom-glow";
/** Her figure's motion there: from the island's size to its own. */
export const HER = "desk-bloom-her";
/** Her seat at the top of the desk (`Seat.ts`) and her figure (`Eris.ts`), among `away.ts`'s parts. */
const SEAT = ".eris-seat";
const FIGURE = ".eris";
/** How a part is marked, and the motion whose end lets it go: her seat, her figure, what comes
 * out of her, and a part of a desk she is nowhere on. */
const LAST = { seat: GLOW, her: HER, out: BLOOM, "": BLOOM } as const;
/** When a part that never drew its motion (hidden, or the page not drawn) is let go. */
export const LET_GO_MS = 2000;

const PROPS = ["--bloom-x", "--bloom-y", "--bloom-n"] as const;

/** Whether `p` is a place in the page: two finite numbers. */
const placeOf = (p: Partial<Point> | undefined): p is Point =>
  Number.isFinite(p?.x) && Number.isFinite(p?.y);

/**
 * Open the desk's chrome in `root` around her, who comes from `from`, or from the top centre of
 * the page when the shell named no place. Answers how to end it early.
 */
export function bloom(root: HTMLElement, from?: Partial<Point>): () => void {
  const win = root.ownerDocument.defaultView ?? window;
  const at = placeOf(from) ? from : { x: win.innerWidth / 2, y: 0 };
  const drawn = PARTS.flatMap(([selector]) => {
    const el = root.querySelector<HTMLElement>(selector);
    if (!el || el.classList.contains("is-out")) return [];
    const box = el.getBoundingClientRect();
    // Not drawn (her seat with other edges, the rail beside her seat): no place to come to, no turn.
    if (box.width === 0 && box.height === 0) return [];
    return [{ el, x: box.left + box.width / 2, y: box.top + box.height / 2 }];
  });
  // She is what arrives: her seat where the desk keeps one, else her figure.
  const her = drawn.find((p) => p.el.matches(SEAT)) ?? drawn.find((p) => p.el.matches(FIGURE));
  // The rest comes out of her where she arrives; with her nowhere on the desk, from where she stood.
  const centre = her ?? at;
  const far = (p: Point) => Math.hypot(centre.x - p.x, centre.y - p.y);
  const rest = drawn.filter((p) => p !== her).sort((a, b) => far(a) - far(b));
  // Each part starts at `start`, as far from its own centre as `x` and `y` say.
  const part = (p: (typeof drawn)[number], as: keyof typeof LAST, start: Point) => ({
    el: p.el,
    as,
    x: start.x - p.x,
    y: start.y - p.y,
  });
  const parts = [
    ...(her ? [part(her, her.el.matches(SEAT) ? "seat" : "her", at)] : []),
    ...rest.map((p) => part(p, her ? "out" : "", centre)),
  ];

  const offs: Array<() => void> = [];
  const letGo = (el: HTMLElement) => {
    delete el.dataset.bloom;
    for (const name of PROPS) el.style.removeProperty(name);
  };
  for (const [n, { el, as, x, y }] of parts.entries()) {
    el.style.setProperty("--bloom-x", `${Math.round(x)}px`);
    el.style.setProperty("--bloom-y", `${Math.round(y)}px`);
    el.style.setProperty("--bloom-n", String(n));
    el.dataset.bloom = as;
    const last = LAST[as];
    offs.push(
      listen(el, "animationend", (event) => {
        const ended = event as AnimationEvent;
        if (ended.target === el && ended.animationName === last) letGo(el);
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

/** Open the desk around her each time the person presses her on her island, unless motion is reduced. */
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
