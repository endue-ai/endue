/**
 * The switcher's preview (ADR 0117): resting the pointer on a desktop shows its name and its windows
 * to scale under it, live while it stays there, and the work in it (issue 1774): what waits for the
 * person, then who works there, a line each. Nothing is in the page until the pointer rests.
 */
import { desktopsOf, windowsOf } from "../shell/actions";
import type { ShellCtx } from "../shell/context";
import { h, render } from "../shell/dom";
import { windowCount } from "./actions";
import { deskMap } from "./map";
import { DOT_CLASS, hasWork, type WorkWho, workIn } from "./work";

const REST_MS = 400;

export interface Peek {
  show(desktop: string, under: HTMLElement): void;
  hide(): void;
  dispose(): void;
}

export function mountPeek(root: HTMLElement, ctx: ShellCtx): Peek {
  const win = root.ownerDocument.defaultView ?? window;
  const el = h("div", { class: "popover desktop-peek", "aria-hidden": "true" });
  let timer: number | undefined;
  let shown: { desktop: string; under: HTMLElement } | undefined;

  const draw = () => {
    if (!shown) return;
    const s = ctx.store.get();
    const d = desktopsOf(s).find((x) => x.id === shown?.desktop);
    if (!d || !shown.under.isConnected) return hide();
    const count = windowsOf(s, d.id).length;
    const work = workIn(s, d.id);
    const line = (who: WorkWho, words: string) =>
      h(
        "span",
        { class: "desktop-peek-who" },
        h("span", { class: DOT_CLASS[who], "data-who": who, "aria-hidden": "true" }),
        words,
      );
    render(el, () => [
      h("span", { class: "desktop-peek-name" }, d.name),
      deskMap(ctx, s, d.id),
      h("span", { class: "desktop-peek-meta" }, windowCount(ctx, count)),
      hasWork(work)
        ? h(
            "span",
            { class: "desktop-peek-work" },
            work.waiting ? line("you", ctx.tr("taskHeadWaiting", { n: work.waiting })) : null,
            work.working.map((w) => line(w.who, w.name)),
          )
        : null,
    ]);
    const r = shown.under.getBoundingClientRect();
    const width = 220;
    el.style.top = `${Math.round(r.bottom + 8)}px`;
    el.style.left = `${Math.round(Math.max(8, Math.min(win.innerWidth - width - 8, r.right - width)))}px`;
    if (!el.isConnected) root.append(el);
  };
  const hide = () => {
    if (timer !== undefined) win.clearTimeout(timer);
    timer = undefined;
    shown = undefined;
    el.remove();
  };
  const off = ctx.store.watch(
    (s) =>
      shown ? [windowsOf(s, shown.desktop), desktopsOf(s), workIn(s, shown.desktop), s.lang] : null,
    draw,
  );
  return {
    show(desktop, under) {
      if (root.ownerDocument.documentElement.classList.contains("is-grabbing")) return;
      hide();
      timer = win.setTimeout(() => {
        timer = undefined;
        shown = { desktop, under };
        draw();
      }, REST_MS);
    },
    hide,
    dispose() {
      off();
      hide();
    },
  };
}
