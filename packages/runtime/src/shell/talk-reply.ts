/**
 * A reply to what an agent answered (ADR 0796): the bubble's Reply sends the talk line to that
 * agent, open with the caret in it, and a chip over the line says the next line follows that
 * answer up. The line then goes where the answer is: the local agent's session, the endue agent's
 * conversation (`talk-send.ts`). It goes with one line to that agent; the chip's close button, or
 * choosing someone else, leaves it out.
 */
import { erisText } from "../eris/copy";
import type { AgentSaid } from "./agent-said";
import type { ShellCtx } from "./context";
import { h } from "./dom";
import { icon } from "./icons";
import type { DeskState } from "./state";

/** The answer the next line to its agent follows up. */
export interface TalkReply {
  view: string;
  /** The answer's id (`AgentSaid.id`). */
  id: string;
  /** What the chip shows of it: its gist. */
  gist: string;
  sessionId?: string;
  conversationId?: string;
}

/** Reply to `said`, agent `view`'s answer: the talk line goes to it, open, following that answer. */
export function replyTo(ctx: Pick<ShellCtx, "store">, view: string, said: AgentSaid): void {
  ctx.store.set((s) => ({
    talkTo: view,
    talkReply: {
      view,
      id: said.id,
      gist: said.line,
      ...(said.sessionId ? { sessionId: said.sessionId } : {}),
      ...(said.conversationId ? { conversationId: said.conversationId } : {}),
    },
    composer: { ...s.composer, open: true },
  }));
  (document.getElementById("composer-input") as HTMLInputElement | null)?.focus();
}

/** The reply that goes with the next line to `view`, if the talk line still goes there. */
export const replyFor = (s: Pick<DeskState, "talkReply" | "talkTo">, view: string) =>
  s.talkReply?.view === view && s.talkTo === view ? s.talkReply : undefined;

/** Take the reply that goes with this line to `view`: it goes with one line only. */
export function takeReply(ctx: Pick<ShellCtx, "store">, view: string): TalkReply | undefined {
  const reply = replyFor(ctx.store.get(), view);
  if (ctx.store.get().talkReply) ctx.store.set({ talkReply: null });
  return reply;
}

/** The chip over the talk line; `draw` answers whether it shows. */
export function talkReplyChip(ctx: Pick<ShellCtx, "store">) {
  const text = h("span", { class: "talk-reply-text" });
  const clear = h(
    "button",
    {
      class: "icon-button talk-chip-clear",
      type: "button",
      onClick: (e: Event) => {
        e.stopPropagation();
        ctx.store.set({ talkReply: null });
      },
    },
    icon("close", 12),
  );
  const el = h(
    "span",
    { class: "desk-chip talk-reply", hidden: true },
    h("span", { class: "talk-reply-lead", "aria-hidden": "true" }, "↩"),
    text,
    clear,
  );
  const draw = (): boolean => {
    const s = ctx.store.get();
    const reply = s.talkTo ? replyFor(s, s.talkTo) : undefined;
    el.hidden = !reply;
    // Hidden, its button still names itself: every icon button of the desk does.
    clear.setAttribute("aria-label", erisText(s.lang, "agentSaid.notFollowing"));
    if (!reply) return false;
    const words = erisText(s.lang, "agentSaid.following", { gist: reply.gist });
    if (text.textContent !== words) text.textContent = words;
    el.title = words;
    return true;
  };
  return { el, draw };
}
