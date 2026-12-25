/**
 * One agent's answer bubble (ADR 0796): a card beside its face with a chip for how it ended, when
 * and how long it took, the line of its reply that says what it came to, and a dot while the person
 * has not seen it. Under the pointer or keyboard focus it opens in place: the whole reply, with
 * Open in its window, Reply and Copy, and a close button that puts it away. Seen and left, it folds
 * to its chip. A press on it opens its window, as before (ADR 0793). While the agent works on a
 * line the person sent it (ADR 0797), it shows that line, how long it has worked, the tools it used
 * and the line it is writing, changed at most once a second, with Stop; when the agent asks, its
 * card's answers as buttons, "answer in my words" where words answer it, and a hint below. Its
 * own buttons show an icon alone, named in their tooltip; an answer's buttons keep its words.
 */
import { erisText } from "../eris/copy";
import type { AgentSaid } from "./agent-said";
import type { ShellCtx } from "./context";
import { h, listen } from "./dom";
import { icon } from "./icons";
import { saidBlocks } from "./said-text";
import type { DeskState } from "./state";
import type { Choice } from "./talk-act";

/** How long the pointer rests on a bubble before it opens in place, and lingers after leaving. */
export const PEEK_MS = 150;
export const LEAVE_MS = 300;
/** How long "copied" shows on Copy. */
const COPIED_MS = 1500;
/** The line an agent is writing changes at most this often (ADR 0797). */
export const WRITING_MS = 1000;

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
  /** Stop the work the bubble shows. */
  stop(): void;
  /** Answer what the agent asks with one of its card's values. */
  choose(value: string): void;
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
  /** While it works: the line the person sent, the tools' chips, and Stop's label when it can. */
  sent?: string;
  tools?: string[];
  stop?: string;
  /** When it asks: its card's answers, "answer in my words" where words do, and a hint below. */
  choices?: Choice[];
  own?: string;
  hint?: string;
}

export interface Bubble {
  el: HTMLElement;
  draw(view: BubbleView): void;
  /** Whether it is open in place now. */
  peeking(): boolean;
  dispose(): void;
}

/** The icons of the bubble's buttons: an icon each, its name in its tooltip and label. */
const ICONS = {
  open: "pop-out",
  reply: "chat",
  copy: "copy",
  copied: "check",
  stop: "stop",
  own: "pencil",
} as const;

/** A button that shows its icon alone, and says what it does in its tooltip and to a reader. */
function iconButton(
  className: string,
  name: keyof typeof ICONS,
  onClick: (e: MouseEvent) => void,
): HTMLButtonElement {
  return h(
    "button",
    {
      class: `icon-button ${className}`,
      type: "button",
      onClick: (e: Event) => {
        e.stopPropagation();
        onClick(e as MouseEvent);
      },
    },
    icon(ICONS[name], 14),
  );
}

/** Name `button` and show `name`'s icon on it. */
function label(button: HTMLButtonElement, name: keyof typeof ICONS, words: string): void {
  if (button.title !== words) {
    button.title = words;
    button.setAttribute("aria-label", words);
  }
  if (button.firstElementChild?.getAttribute("data-icon") !== ICONS[name])
    button.replaceChildren(icon(ICONS[name], 14));
}

function act(name: "open" | "reply" | "copy", onClick: (e: MouseEvent) => void) {
  const button = iconButton("agent-float-said-act", name, onClick);
  button.dataset.act = name;
  return button;
}

export function makeBubble(ctx: Pick<ShellCtx, "ticker">, hooks: BubbleHooks): Bubble {
  const chip = h("span", { class: "agent-float-said-chip" });
  const meta = h("span", { class: "agent-float-said-meta" });
  const line = h("span", { class: "agent-float-said-line" });
  const sent = h("span", { class: "agent-float-said-sent" });
  const main = h(
    "button",
    { class: "btn agent-float-said-main", type: "button" },
    sent,
    h("span", { class: "agent-float-said-head" }, chip, meta),
    line,
  );
  const tools = h("span", { class: "agent-float-said-tools" });
  const stop = iconButton("agent-float-said-stop", "stop", () => hooks.stop());
  const work = h("div", { class: "agent-float-said-work" }, tools, stop);
  const choices = h("div", { class: "agent-float-said-choices", role: "group" });
  const hint = h("p", { class: "agent-float-said-hint" });
  const full = h("div", { class: "agent-float-said-full eris-prose" });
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
        label(copy, "copied", erisText(view?.lang ?? "en", "agentSaid.copied"));
        copied?.();
        copied = ctx.ticker.after(COPIED_MS, () => {
          copied = undefined;
          if (view) label(copy, "copy", erisText(view.lang, "agentSaid.copy"));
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
    work,
    choices,
    hint,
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
  let drawnChoices = "";
  /** When the line being written last changed. */
  let wroteAt = Number.NEGATIVE_INFINITY;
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
    const writing = said.state === "working";
    if (line.textContent !== next.line) {
      // What it writes changes calmly: at most once a second; the next draw catches up.
      const now = ctx.ticker.now();
      if (!writing || !line.textContent || now - wroteAt >= WRITING_MS) {
        line.textContent = next.line;
        wroteAt = now;
      }
    }
    line.hidden = !line.textContent;
    main.title = next.line;
    sent.textContent = next.sent ? `↳ ${next.sent}` : "";
    sent.hidden = !next.sent;
    sent.title = next.sent ? erisText(lang, "agentSaid.sent", { line: next.sent }) : "";
    drawWork(next);
    drawChoices(next);
    // Buttons to press in the card itself: opened in place, it only grows below them, so none
    // moves from under the pointer (ADR 0797).
    el.toggleAttribute("data-acting", !work.hidden || !choices.hidden);
    hint.textContent = next.hint ?? "";
    hint.hidden = !next.hint;
    const text = said.text?.trim() || next.line;
    if (text !== drawnText) {
      drawnText = text;
      full.replaceChildren(...saidBlocks(text));
    }
    label(open, "open", erisText(lang, "agentSaid.open"));
    label(reply, "reply", erisText(lang, "agentSaid.reply"));
    reply.hidden = writing || !!next.own;
    copy.hidden = writing;
    if (!copied) label(copy, "copy", erisText(lang, "agentSaid.copy"));
    close.setAttribute("aria-label", erisText(lang, "agentSaid.close"));
    main.setAttribute(
      "aria-label",
      [
        next.unread ? erisText(lang, "agentSaid.new") : "",
        next.sent ? erisText(lang, "agentSaid.sent", { line: next.sent }) : "",
        next.chip,
        next.meta,
        next.line,
      ]
        .filter(Boolean)
        .join(", "),
    );
  };
  const drawWork = (next: BubbleView) => {
    const chips = next.tools ?? [];
    if (tools.childElementCount !== chips.length || tools.textContent !== chips.join(""))
      tools.replaceChildren(
        ...chips.map((c) => h("span", { class: "desk-chip agent-float-said-tool" }, c)),
      );
    if (next.stop) label(stop, "stop", next.stop);
    stop.hidden = !next.stop;
    work.hidden = !chips.length && !next.stop;
  };
  /** "Answer in my words": its icon, at the end of the answers. */
  const own = (words: string) => {
    const button = iconButton("agent-float-said-own", "own", () => hooks.reply());
    label(button, "own", words);
    return button;
  };
  const drawChoices = (next: BubbleView) => {
    const all = next.choices ?? [];
    const key = JSON.stringify([all, next.own]);
    choices.hidden = !all.length && !next.own;
    if (key === drawnChoices) return;
    drawnChoices = key;
    choices.replaceChildren(
      ...all.map((c) =>
        h(
          "button",
          {
            class: `btn ${c.primary ? "btn-primary" : "btn-outline"} btn-xs agent-float-said-choice`,
            type: "button",
            "data-value": c.value,
            onClick: (e: Event) => {
              e.stopPropagation();
              hooks.choose(c.value);
            },
          },
          c.label,
        ),
      ),
      ...(next.own ? [own(next.own)] : []),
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
