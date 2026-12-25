/**
 * Her answer place (ADR 0875): her answers drop from her seat at the top centre, one at a time,
 * with a row of dots under it to page through the ones before (the arrows, ← → and a scroll too,
 * `wheel.ts`). An answer folds after its seconds unless the person points at it, works in it or
 * acted in it once; folded, the place is a small pill that opens it again. Dragging an answer by its top edge takes it out to
 * a window of its own (`float.ts`); Enter on the grip does the same. While her task panel is open,
 * which drops from the seat too, the place stays folded; while the screen is shared it hides, as
 * her card did (ADR 0632). The place names the answer of the newest turn, so her turn's card
 * leaves its words to it (`data-turn-shown`).
 */
import { showsOverApps } from "../attention/state";
import type { ShellCtx } from "../shell/context";
import { h, listen, render } from "../shell/dom";
import { icon } from "../shell/icons";
import { underSeat } from "../shell/under-seat";
import type { Answer } from "./answers";
import { answerText, type ErisAnswerCopyKey } from "./copy";
import type { Floats } from "./float";
import type { AnswerHub } from "./hub";
import type { Views } from "./views";
import { wheelPager } from "./wheel";

/** How far the pointer goes before a press on the top edge is a drag. */
const DRAG = 8;
/** Let go this near where it started, the answer goes back to the place. */
const BACK = 48;

export interface Place {
  readonly el: HTMLElement;
  dispose(): void;
}

export function mountPlace(
  root: HTMLElement,
  ctx: Pick<ShellCtx, "store" | "attention">,
  hub: AnswerHub,
  views: Views,
  floats: () => Floats | undefined,
): Place {
  const doc = root.ownerDocument;
  const answers = hub.answers;
  const t = (key: ErisAnswerCopyKey, vars?: Record<string, string>) =>
    answerText(ctx.store.get().lang, key, vars);

  const grip = h("div", { class: "ea-grip", role: "button", tabindex: "0" });
  // Her eye beside the title: what the place shows, she sees with the person's next line.
  const seen = h("span", { class: "ea-seen" }, icon("eye", 14));
  const title = h("h3", { class: "ea-title" });
  const fold = h(
    "button",
    { class: "icon-button ea-fold", type: "button", onClick: () => answers.fold() },
    icon("chevron-up", 16),
  );
  const head = h("header", { class: "ea-head" }, grip, seen, title, fold);
  const body = h("div", { class: "ea-body" });
  const prev = h(
    "button",
    { class: "icon-button ea-prev", type: "button", onClick: () => answers.go(-1) },
    icon("chevron-left", 16),
  );
  const next = h(
    "button",
    { class: "icon-button ea-next", type: "button", onClick: () => answers.go(1) },
    icon("chevron-right", 16),
  );
  const dots = h("div", { class: "ea-dots", role: "group" });
  const pos = h("span", { class: "ea-pos" });
  const pillDots = h("span", { class: "ea-pill-dots", "aria-hidden": "true" });
  const pillText = h("span", { class: "ea-pill-text" });
  const pill = h(
    "button",
    {
      class: "btn ea-pill",
      type: "button",
      onClick: () => answers.current && answers.show(answers.current),
    },
    pillDots,
    pillText,
  );
  const el = h(
    "section",
    { class: "popover eris-answers", hidden: true },
    head,
    body,
    h("footer", { class: "ea-foot" }, prev, dots, next, pos),
    pill,
  );
  root.append(el);

  let timer: ReturnType<typeof setTimeout> | undefined;
  let pointed = false;
  let focused = false;
  const stop = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const arm = () => {
    stop();
    const current = answers.get(answers.current);
    if (!answers.open || !current || current.touched || pointed || focused) return;
    timer = setTimeout(() => answers.fold(), current.seconds * 1000);
  };
  const blocked = () =>
    (!!ctx.attention && !showsOverApps(ctx.attention.now())) || ctx.store.get().taskPanel;

  const dotOf = (a: Answer, n: number, current: string | null) => {
    const label = t("dot", { n: String(n + 1), title: a.title || t("label") });
    return h("button", {
      class: "icon-button ea-dot",
      type: "button",
      "data-key": `dot-${a.id}`,
      "aria-label": label,
      title: label,
      "aria-current": a.id === current ? "true" : undefined,
      "data-touched": a.touched || undefined,
      onClick: () => answers.show(a.id),
    });
  };

  const draw = () => {
    // An answer out in a window of its own has left the place: no dot, no count, no page here.
    const list = answers.list.filter((a) => !answers.isOut(a.id));
    const current = answers.get(answers.current);
    // A place with nothing, or that must not show now, hides; it comes back as it was.
    const hide = !list.length || blocked();
    el.hidden = hide;
    if (hide) return stop();
    const open = answers.open && !!current;
    el.dataset.state = open ? "open" : "folded";
    // One answer has nothing to page through: no row of dots under it.
    el.toggleAttribute("data-single", list.length === 1);
    if (current) {
      const view = views.of(current);
      if (view.parentElement !== body) body.replaceChildren(view);
      title.textContent = current.title || t("label");
    } else body.replaceChildren();
    const at = current ? list.findIndex((a) => a.id === current.id) + 1 : 0;
    render(dots, () => list.map((a, n) => dotOf(a, n, answers.current)));
    pillDots.replaceChildren(
      ...list.map((a) =>
        h("span", { class: "ea-pill-dot", "data-on": a.id === answers.current || undefined }),
      ),
    );
    pos.textContent = at ? `${at} / ${list.length}` : "";
    pillText.textContent = t("count", { n: String(list.length) });
    prev.disabled = at <= 1;
    next.disabled = at === 0 || at >= list.length;
    el.toggleAttribute("data-turn-shown", open && hub.ofNewestTurn(answers.current));
    arm();
  };

  const words = () => {
    el.setAttribute("aria-label", t("place"));
    grip.setAttribute("aria-label", t("grip"));
    grip.title = t("grip");
    for (const [b, key] of [
      [fold, "fold"],
      [prev, "older"],
      [next, "newer"],
    ] as const) {
      b.setAttribute("aria-label", t(key));
      b.title = t(key);
    }
    seen.title = t("seen");
    el.setAttribute("aria-description", t("seen"));
    pill.setAttribute("aria-label", t("unfold"));
  };

  // Dragging an answer out by the top edge, or Enter on the grip.
  let press: { x: number; y: number; id: string; torn: boolean } | null = null;
  head.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !answers.current || (e.target as Element).closest("button")) return;
    e.preventDefault();
    press = { x: e.clientX, y: e.clientY, id: answers.current, torn: false };
  });
  const offMove = listen(doc, "pointermove", (e) => {
    const p = e as PointerEvent;
    if (!press) return;
    const f = floats();
    if (!press.torn) {
      if (Math.hypot(p.clientX - press.x, p.clientY - press.y) < DRAG || !f) return;
      press.torn = true;
      f.tear(press.id, p.clientX, p.clientY);
    } else f?.follow(p.clientX, p.clientY);
  });
  const offUp = listen(doc, "pointerup", (e) => {
    const p = e as PointerEvent;
    if (!press) return;
    const was = press;
    press = null;
    if (!was.torn) return;
    floats()?.drop();
    if (Math.hypot(p.clientX - was.x, p.clientY - was.y) < BACK) answers.back(was.id);
  });
  grip.addEventListener("keydown", (e) => {
    if ((e.key !== "Enter" && e.key !== " ") || !answers.current) return;
    e.preventDefault();
    floats()?.open(answers.current);
  });

  el.addEventListener("keydown", (e) => {
    const target = e.target as HTMLElement;
    if (e.key === "Escape" && answers.open) {
      e.preventDefault();
      e.stopPropagation();
      answers.fold();
      pill.focus();
      return;
    }
    if (target.closest("input, textarea, [role='tablist']")) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      if (answers.go(e.key === "ArrowLeft" ? -1 : 1)) e.preventDefault();
    }
  });
  // A swipe or a turn of the wheel pages, once a long answer has scrolled to its end.
  const offWheel = listen(
    el,
    "wheel",
    wheelPager({
      edge: el,
      go: (step) => answers.go(step),
      pages: () =>
        answers.open &&
        !!answers.current &&
        answers.list.filter((a) => !answers.isOut(a.id)).length > 1,
    }),
    { passive: false },
  );
  el.addEventListener("pointerenter", () => {
    pointed = true;
    arm();
  });
  el.addEventListener("pointerleave", () => {
    pointed = false;
    arm();
  });
  el.addEventListener("focusin", () => {
    focused = true;
    arm();
  });
  el.addEventListener("focusout", (e) => {
    const to = (e as FocusEvent).relatedTarget as Node | null;
    focused = !!to && el.contains(to);
    arm();
  });

  const offs = [
    answers.onChange((change) => {
      // A new answer while her task panel is open waits folded under it.
      if (change === "added" && ctx.store.get().taskPanel) answers.fold();
      words();
      draw();
    }),
    ctx.store.watch(
      (s) => [s.lang, s.taskPanel],
      () => {
        if (ctx.store.get().taskPanel) answers.fold();
        words();
        draw();
      },
    ),
    // While the screen is shared the place hides, and comes back folded (ADR 0632).
    ctx.attention?.watch((state) => {
      if (!showsOverApps(state)) answers.fold();
      draw();
    }) ?? (() => {}),
    offMove,
    offUp,
    offWheel,
    underSeat(el, "answers"),
  ];
  words();
  draw();
  return {
    el,
    dispose() {
      stop();
      for (const off of offs) off();
      el.remove();
    },
  };
}
