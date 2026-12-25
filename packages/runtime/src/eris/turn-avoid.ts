/** What her card keeps clear of (`said.ts`): the talk line with her question on it (talk-ask.ts), and
 * the field the person types in. */
import type { Avoid, Box } from "./said";

const boxIn = (el: Element | null, root: HTMLElement): Box | null => {
  if (!el || el.getClientRects().length === 0) return null;
  const r = el.getBoundingClientRect();
  const f = root.getBoundingClientRect();
  return { x: r.left - f.left, y: r.top - f.top, width: r.width, height: r.height };
};

const both = (a: Box | null, b: Box | null): Box | null => {
  if (!a || !b) return a ?? b;
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  const right = Math.max(a.x + a.width, b.x + b.width);
  return { x, y, width: right - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
};

/** What to keep clear of now, in `root`'s coordinates. */
export function avoidOf(root: HTMLElement, resting: boolean): Avoid {
  const doc = root.ownerDocument;
  const pill = doc.querySelector(".composer");
  const line = both(boxIn(pill, root), boxIn(pill?.querySelector(".talk-ask") ?? null, root));
  const active = doc.activeElement as HTMLElement | null;
  const typing =
    active &&
    !active.closest(".composer") &&
    (active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement ||
      active.isContentEditable);
  return { line, field: typing ? boxIn(active, root) : null, resting };
}
