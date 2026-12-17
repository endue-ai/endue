/**
 * One agent's answer bubble (ADR 0796): a card beside its face with a chip for how it ended, when
 * and how long it took, the line of its reply that says what it came to, and a dot while the person
 * has not seen it. Under the pointer or keyboard focus it opens in place: the whole reply, with
 * Open in its window, Reply and Copy, and a close button that puts it away. Seen and left, it folds
 * to its chip. A press on it opens its window, as before (ADR 0793).
 */
import { erisText } from "../eris/copy";
import type { AgentSaid } from "./agent-said";
import type { ShellCtx } from "./context";
import { h, listen } from "./dom";
import { icon } from "./icons";
import { saidBlocks } from "./said-text";
import type { DeskState } from "./state";

/** How long the pointer rests on a bubble before it opens in place, and lingers after leaving. */
export const PEEK_MS = 150;
export const LEAVE_MS = 300;
/** How long "copied" shows on Copy. */
const COPIED_MS = 1500;

/** What the bubble does for its owner. */
export interface BubbleHooks {
  /** Open where the answer is: the press on the bubble, or its Open button. */
  open(e: MouseEvent): void;
  reply(): void;
  /** Put the answer away. */
  close(): void;
  /** The person looked at it: it opened in place. */
  look(): void;
  /** It closed again: the pointer and the focus left it. */
  leave(): void;
}

/** How the bubble shows its answer now. */
export interface BubbleView {
  lang: DeskState["lang"];
  said: AgentSaid;
  chip: string;
  meta: string;
  line: string;
  unread: boolean;
  folded: boolean;
}

export interface Bubble {
  el: HTMLElement;
  draw(view: BubbleView): void;
  /** Whether it is open in place now. */
  peeking(): boolean;
  dispose(): void;
}

function act(name: string, onClick: (e: MouseEvent) => void): HTMLButtonElement {
  return h("button", {
    class: "btn btn-xs agent-float-said-act",
    type: "button",
    "data-act": name,
    onClick: (e: Event) => {
      e.stopPropagation();
      onClick(e as MouseEvent);
    },
  });
}

export function makeBubble(ctx: Pick<ShellCtx, "ticker">, hooks: BubbleHooks): Bubble {
  const chip = h("span", { class: "agent-float-said-chip" });
  const meta = h("span", { class: "agent-float-said-meta" });
  const line = h("span", { class: "agent-float-said-line" });
  const main = h(
    "button",
    { class: "btn agent-float-said-main", type: "button" },
    h("span", { class: "agent-float-said-head" }, chip, meta),
    line,
  );
  const full = h("div", { class: "agent-float-said-full" });
  let view: BubbleView | undefined;
  let copied: (() => void) | undefined;
  const open = act("open", (e) => hooks.open(e));
  const reply = act("reply", () => hooks.reply());
  const copy = act("copy", () => {
    const said = view?.said;
    if (!said) return;
    void navigator.clipboard
      ?.writeText(said.text ?? said.line)
      .then(() => {
        copy.textContent = erisText(view?.lang ?? "en", "agentSaid.copied");
        copied?.();
        copied = ctx.ticker.after(COPIED_MS, () => {
          copied = undefined;
          if (view) copy.textContent = erisText(view.lang, "agentSaid.copy");
        });
      })
      .catch(() => undefined);
  });
  const close = h(
    "button",
    {
      class: "icon-button agent-float-said-close",
      type: "button",
      onClick: (e: Event) => {
        e.stopPropagation();
        hooks.close();
      },
    },
    icon("close", 12),
  );
  const el = h(
    "div",
    { class: "agent-float-said", role: "group" },
    h("span", { class: "agent-float-said-new", "aria-hidden": "true" }),
    main,
    full,
    h("div", { class: "agent-float-said-acts" }, open, reply, copy),
    close,
  );
  let hover = false;
  let focus = false;
  let peek = false;
  let pending: (() => void) | undefined;
  const later = (ms: number, then: () => void) => {
    pending?.();
    pending = ctx.ticker.after(ms, () => {
      pending = undefined;
      then();
    });
  };
  const setPeek = (on: boolean) => {
    if (peek === on) return;
    peek = on;
    el.toggleAttribute("data-peek", on);
    if (on) hooks.look();
    else hooks.leave();
  };
  let drawnText: string | undefined;
  const offs = [
    listen(main, "click", (e) => {
      e.stopPropagation();
      hooks.open(e as MouseEvent);
    }),
    // A press on the whole reply opens its window too, unless it chose words to copy.
    listen(full, "click", (e) => {
      e.stopPropagation();
      if (!document.getSelection()?.toString()) hooks.open(e as MouseEvent);
    }),
    listen(el, "pointerenter", () => {
      hover = true;
      later(PEEK_MS, () => setPeek(true));
    }),
    listen(el, "pointerleave", () => {
      hover = false;
      later(LEAVE_MS, () => setPeek(hover || focus));
    }),
    listen(el, "focusin", () => {
      focus = true;
      setPeek(true);
    }),
    listen(el, "focusout", (e) => {
      if (el.contains((e as FocusEvent).relatedTarget as Node | null)) return;
      focus = false;
      if (!hover) setPeek(false);
    }),
  ];
  const draw = (next: BubbleView) => {
    view = next;
    const { lang, said } = next;
    el.dataset.state = said.state;
    el.dataset.mode = next.folded ? "folded" : "full";
    el.toggleAttribute("data-unread", next.unread);
    if (chip.textContent !== next.chip) chip.textContent = next.chip;
    if (meta.textContent !== next.meta) meta.textContent = next.meta;
    meta.hidden = !next.meta;
    if (line.textContent !== next.line) line.textContent = next.line;
    line.hidden = !next.line;
    main.title = next.line;
    const text = said.text?.trim() || next.line;
    if (text !== drawnText) {
      drawnText = text;
      full.replaceChildren(...saidBlocks(text));
    }
    open.textContent = erisText(lang, "agentSaid.open");
    reply.textContent = erisText(lang, "agentSaid.reply");
    if (!copied) copy.textContent = erisText(lang, "agentSaid.copy");
    close.setAttribute("aria-label", erisText(lang, "agentSaid.close"));
    main.setAttribute(
      "aria-label",
      [next.unread ? erisText(lang, "agentSaid.new") : "", next.chip, next.meta, next.line]
        .filter(Boolean)
        .join(", "),
    );
  };
  return {
    el,
    draw,
    peeking: () => peek,
    dispose: () => {
      pending?.();
      copied?.();
      for (const off of offs) off();
    },
  };
}
