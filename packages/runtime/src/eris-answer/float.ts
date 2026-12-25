/**
 * Her answers in windows of their own (ADR 0875): the person drags an answer out of her place and
 * it stays where they drop it, a light card on the desk's page rather than an app window, so the
 * desk grows no heavier. Three at most: a fourth sends the oldest back to the place's list. Each
 * is the same answer as in the place, with what the person did in it; its strip moves it, and its
 * buttons put it back in the place or close it (it stays in the place's list). Overlays
 * (`.popover`), so the compositor draws them above windows and lets them take presses.
 */
import type { ShellCtx } from "../shell/context";
import { h, listen } from "../shell/dom";
import { icon } from "../shell/icons";
import type { Answers } from "./answers";
import { answerText } from "./copy";
import type { Views } from "./views";

/** A window of its own is this wide; where it starts when no pointer put it there. */
const WIDTH = 360;
const STEP = 24;

export interface Floats {
  /** Take `id` out of the place into a window that follows the pointer from (`x`, `y`). */
  tear(id: string, x: number, y: number): void;
  /** The torn window follows the pointer. */
  follow(x: number, y: number): void;
  /** The pointer let go; the torn window stays where it is. */
  drop(): void;
  /** Out to a window of its own at the next free spot under her place (the keyboard's way). */
  open(id: string): void;
  /** Bring its window to the front and give it the focus. */
  focus(id: string): void;
  dispose(): void;
}

interface Spot {
  x: number;
  y: number;
}

export function mountFloats(
  root: HTMLElement,
  ctx: Pick<ShellCtx, "store">,
  answers: Answers,
  views: Views,
  under: () => DOMRect | null,
): Floats {
  const doc = root.ownerDocument;
  const t = (key: Parameters<typeof answerText>[1]) => answerText(ctx.store.get().lang, key);
  const els = new Map<string, HTMLElement>();
  const spots = new Map<string, Spot>();
  let torn: { id: string; dx: number; dy: number } | null = null;

  const bounds = () => root.getBoundingClientRect();
  const place = (id: string, spot: Spot) => {
    const box = bounds();
    const el = els.get(id);
    const w = el?.offsetWidth || WIDTH;
    const hgt = el?.offsetHeight || 120;
    // Whole on the page where it fits, its strip at least where it does not.
    const x = Math.max(0, Math.min(spot.x, box.width - w));
    const y = Math.max(0, Math.min(spot.y, box.height - Math.min(hgt, box.height)));
    spots.set(id, { x, y });
    if (el) {
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
    }
  };
  /** The window last moved or opened stands over the others (the page's order). */
  const front = (id: string) => {
    const el = els.get(id);
    if (el && root.lastElementChild !== el) root.append(el);
  };

  const make = (id: string) => {
    const title = h("span", { class: "ea-float-title" });
    const back = h(
      "button",
      { class: "icon-button ea-float-back", type: "button", onClick: () => answers.back(id) },
      icon("chevron-up", 16),
    );
    const close = h(
      "button",
      { class: "icon-button ea-float-close", type: "button", onClick: () => answers.closeOut(id) },
      icon("close", 16),
    );
    const head = h("header", { class: "ea-float-head" }, title, back, close);
    const body = h("div", { class: "ea-float-body" });
    const el = h("section", { class: "popover ea-float", "data-key": id }, head, body);
    head.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || (e.target as Element).closest("button")) return;
      e.preventDefault();
      front(id);
      const spot = spots.get(id) ?? { x: 0, y: 0 };
      const box = bounds();
      torn = { id, dx: e.clientX - box.left - spot.x, dy: e.clientY - box.top - spot.y };
    });
    return el;
  };

  const sync = () => {
    for (const [id, el] of els) {
      if (answers.isOut(id)) continue;
      el.remove();
      els.delete(id);
      spots.delete(id);
    }
    answers.out.forEach((id, n) => {
      const answer = answers.get(id);
      if (!answer) return;
      let el = els.get(id);
      if (!el) {
        el = make(id);
        els.set(id, el);
        root.append(el);
      }
      const body = el.querySelector(".ea-float-body");
      const view = views.of(answer);
      if (body && view.parentElement !== body) body.replaceChildren(view);
      const title = el.querySelector(".ea-float-title");
      if (title) title.textContent = answer.title || t("label");
      el.setAttribute("aria-label", answer.title || t("label"));
      el.querySelector(".ea-float-back")?.setAttribute("aria-label", t("back"));
      el.querySelector(".ea-float-back")?.setAttribute("title", t("back"));
      el.querySelector(".ea-float-close")?.setAttribute("aria-label", t("close"));
      el.querySelector(".ea-float-close")?.setAttribute("title", t("close"));
      if (!spots.has(id)) {
        const below = under();
        const box = bounds();
        const x = below ? below.left - box.left + (below.width - WIDTH) / 2 : box.width / 2;
        const y = below ? below.bottom - box.top + STEP : STEP * 4;
        place(id, { x: x + n * STEP, y: y + n * STEP });
      }
    });
  };

  const offAnswers = answers.onChange(sync);
  const offMove = listen(doc, "pointermove", (e) => {
    if (!torn) return;
    const p = e as PointerEvent;
    const box = bounds();
    place(torn.id, { x: p.clientX - box.left - torn.dx, y: p.clientY - box.top - torn.dy });
  });
  const offUp = listen(doc, "pointerup", () => {
    torn = null;
  });

  return {
    tear(id, x, y) {
      const box = bounds();
      spots.set(id, { x: x - box.left - WIDTH / 2, y: y - box.top - 16 });
      answers.pop(id);
      torn = { id, dx: WIDTH / 2, dy: 16 };
      place(id, { x: x - box.left - WIDTH / 2, y: y - box.top - 16 });
      front(id);
    },
    follow(x, y) {
      if (!torn) return;
      const box = bounds();
      place(torn.id, { x: x - box.left - torn.dx, y: y - box.top - torn.dy });
    },
    drop() {
      torn = null;
    },
    open(id) {
      answers.pop(id);
      this.focus(id);
    },
    focus(id) {
      const el = els.get(id);
      if (!el) return;
      front(id);
      el.querySelector<HTMLElement>(".ea-float-back")?.focus();
    },
    dispose() {
      offAnswers();
      offMove();
      offUp();
      for (const el of els.values()) el.remove();
      els.clear();
    },
  };
}
