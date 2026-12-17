/**
 * Keeps each floating profile's answer bubble (`agent-said-bubble.ts`) on the face it belongs to
 * (ADR 0770, ADR 0796): drawn while there is an answer, hidden while the screen is shared, put away
 * by its close button. An answer not seen yet keeps the whole bubble; seen, it folds to its chip a
 * moment after the pointer leaves. A press, or its Open button, opens where the answer is: the
 * agent's session on its screen, or the endue agent's conversation; Reply sends the talk line to
 * the agent following that answer (`talk-reply.ts`). Its time reads again each half minute, and
 * each second while an agent works (ADR 0797), when Stop ends the work and the card's buttons
 * answer what the agent asks (`talk-act.ts`), which Eris asks too (`talk-asks.ts`).
 */

import { showsOverApps } from "../attention/state";
import { asksFor } from "../eris/asks";
import { erisText } from "../eris/copy";
import { agentConversationPage, ENDUE_AGENT_VIEW } from "../system/endue-ids";
import { openTalk } from "../system/endue-open";
import { selectLocalAgent } from "../system/local-agents";
import { isLocalAgent, LOCAL_VIEW } from "../system/local-ids";
import { agentOfView, openAgent } from "./agent-ref";
import {
  type AgentSaid,
  agentSaid,
  saidChip,
  saidLine,
  saidMeta,
  sideOf,
  toolChips,
} from "./agent-said";
import { type Bubble, type BubbleView, makeBubble, WRITING_MS } from "./agent-said-bubble";
import { markSaid, saidGone, saidSeen } from "./agent-said-marks";
import type { ShellCtx } from "./context";
import type { DeskState } from "./state";
import { answerChoice, choicesOf, stopSend, takesWords } from "./talk-act";
import { voiceAskId, watchSendAsks } from "./talk-asks";
import { replyTo } from "./talk-reply";
import { sendOf } from "./talk-sends";

/** How long a seen bubble stays whole after the pointer leaves it, before it folds. */
export const FOLD_MS = 4000;
/** How often the bubbles' "minutes ago" reads again. */
const AGO_MS = 30_000;

/** The session of agent `id` her latest run of it worked in. */
function sessionOf(s: DeskState, id: string): string | undefined {
  const mine = s.localRuns.filter((r) => r.agent === id && s.erisRuns.includes(r.runId));
  return mine.at(-1)?.sessionId;
}

/** Open where agent `view`'s answer `said` is, and let its bubble go. */
function openSaid(ctx: ShellCtx, view: string, said: AgentSaid, e: MouseEvent): void {
  const s = ctx.store.get();
  markSaid(ctx, view, said, true);
  const sent = s.agentSends?.find((x) => x.view === view);
  const base = sent ? `send:${sent.at}` : "";
  if (sent && (said.id === base || said.id.startsWith(`${base}:`))) {
    // Opened, the line's answer is seen: its bubble goes. Work going on, or a question, goes on
    // in the window, and its answer still comes to the bubble (ADR 0797).
    if (said.id === base)
      ctx.store.set((now) => ({ agentSends: now.agentSends.filter((x) => x !== sent) }));
    const ref = agentOfView(view);
    if (ref?.kind === "local" && isLocalAgent(ref.id))
      selectLocalAgent(ctx, ref.id, said.sessionId ?? sent.sessionId);
    // An endue agent's window on the conversation the line went into; ⌘ opens endue.ai.
    else if (ref?.kind === "endue" && sent.conversationId)
      openTalk(ctx, { url: agentConversationPage(ref.id, sent.conversationId) }, e);
    else if (ref) openAgent(ctx, ref);
    if (ref) return;
  }
  if (said.url) {
    // Its conversation in its window on the desk; ⌘ opens endue.ai (ADR 0774).
    openTalk(ctx, { url: said.url }, e);
    return;
  }
  const local = view.startsWith(LOCAL_VIEW) ? view.slice(LOCAL_VIEW.length) : "";
  if (isLocalAgent(local)) {
    selectLocalAgent(ctx, local, sessionOf(s, local));
    return;
  }
  const ref = agentOfView(view);
  if (ref && view.startsWith(ENDUE_AGENT_VIEW)) openAgent(ctx, ref);
}

/** Keep each floating profile's bubble in `layer` (the profiles' own); returns its end. */
export function mountAgentSaid(layer: HTMLElement, ctx: ShellCtx): () => void {
  const bubbles = new Map<HTMLElement, Bubble>();
  /** When the desk first had each answer, on the ticker: its "minutes ago". */
  const came = new Map<string, number>();
  /** Until when a seen bubble stays whole, by its profile's view. */
  const hold = new Map<string, number>();
  let tick: (() => void) | undefined;
  let tickEvery = AGO_MS;
  const current = (float: HTMLElement) => agentSaid(ctx.store.get(), float.dataset.view ?? "");
  const hooksOf = (float: HTMLElement) => {
    const view = () => float.dataset.view ?? "";
    const withSaid = (then: (said: AgentSaid) => void) => () => {
      const said = current(float);
      if (said) then(said);
    };
    return {
      open: (e: MouseEvent) => {
        const said = current(float);
        if (said) openSaid(ctx, view(), said, e);
      },
      reply: withSaid((said) => {
        markSaid(ctx, view(), said);
        replyTo(ctx, view(), { ...said, ...replySession(view(), said) });
      }),
      close: withSaid((said) => markSaid(ctx, view(), said, true)),
      look: withSaid((said) => markSaid(ctx, view(), said)),
      leave: () => {
        hold.set(view(), ctx.ticker.now() + FOLD_MS);
        ctx.ticker.after(FOLD_MS + 50, later);
        later();
      },
      stop: () => void stopSend(ctx, view()).catch(() => undefined),
      choose: (value: string) => void answerChoice(ctx, view(), value),
    };
  };
  /** What the bubble shows of work going on, or of what the agent asks (ADR 0797). */
  const extra = (s: DeskState, view: string, said: AgentSaid): Partial<BubbleView> => {
    if (said.state === "working")
      return {
        ...(said.sent ? { sent: said.sent } : {}),
        tools: toolChips(s.lang, said.tools),
        ...(said.stoppable ? { stop: erisText(s.lang, "agentSaid.stop") } : {}),
      };
    const q = said.question;
    if (said.state !== "asks" || !q) return {};
    const send = sendOf(s, view);
    const asked = send && asksFor(ctx.store).asked()?.ask.id === voiceAskId(send);
    const hint = said.answerFailed
      ? erisText(s.lang, "agentSaid.answerFailed", { reason: said.answerFailed })
      : asked
        ? erisText(s.lang, "agentSaid.sayIt")
        : undefined;
    return {
      choices: choicesOf(q),
      ...(takesWords(q) ? { own: erisText(s.lang, "agentSaid.ownWords") } : {}),
      ...(hint ? { hint } : {}),
    };
  };
  /** Where a reply to her task's answer goes: the session her run of the agent worked in. */
  const replySession = (view: string, said: AgentSaid) => {
    const local = view.startsWith(LOCAL_VIEW) ? view.slice(LOCAL_VIEW.length) : "";
    const session = said.sessionId ?? (local ? sessionOf(ctx.store.get(), local) : undefined);
    return session ? { sessionId: session } : {};
  };
  const draw = () => {
    const s = ctx.store.get();
    const now = ctx.ticker.now();
    const sharing = !!ctx.attention && !showsOverApps(ctx.attention.now());
    const floats = [...layer.querySelectorAll<HTMLElement>(".agent-float[data-view]")];
    for (const [float, bubble] of bubbles) {
      if (floats.includes(float)) continue;
      bubble.dispose();
      bubble.el.remove();
      bubbles.delete(float);
    }
    let showing = false;
    let working = false;
    for (const float of floats) {
      const view = float.dataset.view ?? "";
      const said = sharing ? undefined : agentSaid(s, view);
      let bubble = bubbles.get(float);
      if (!said || saidGone(s, view, said)) {
        if (bubble) bubble.el.hidden = true;
        continue;
      }
      if (!bubble) {
        bubble = makeBubble(ctx, hooksOf(float));
        float.append(bubble.el);
        bubbles.set(float, bubble);
      }
      showing = true;
      working ||= said.state === "working";
      if (!came.has(said.id)) came.set(said.id, now);
      const seen = saidSeen(s, view, said);
      bubble.el.hidden = false;
      bubble.draw({
        lang: s.lang,
        said,
        chip: saidChip(s.lang, said),
        meta: saidMeta(s.lang, said, now - (came.get(said.id) ?? now), now),
        line: saidLine(s.lang, said),
        // Work going on is not an answer: no dot for it (ADR 0797).
        unread: !seen && said.state !== "working",
        folded: seen && !bubble.peeking() && now >= (hold.get(view) ?? 0),
        ...extra(s, view, said),
      });
      bubble.el.dataset.side = sideOf(layer, float, bubble.el);
    }
    // While an agent works, its time and the line it writes read again each second.
    const every = working ? WRITING_MS : AGO_MS;
    if (tick && tickEvery !== every) {
      tick();
      tick = undefined;
    }
    if (showing && !tick) {
      tickEvery = every;
      tick = ctx.ticker.after(every, () => {
        tick = undefined;
        draw();
      });
    }
  };
  const later = () => queueMicrotask(draw);
  const offs = [
    // After the profiles draw in the same change.
    ctx.store.watch(
      (s) => [
        s.erisThreads,
        s.erisTasks,
        s.floats,
        s.lang,
        s.localRuns,
        s.agentSends,
        s.agentSaidMarks,
      ],
      later,
    ),
    ...(ctx.attention ? [ctx.attention.watch(later)] : []),
    asksFor(ctx.store).onFront(later),
    watchSendAsks(ctx),
  ];
  draw();
  return () => {
    tick?.();
    for (const off of offs) off();
    for (const bubble of bubbles.values()) {
      bubble.dispose();
      bubble.el.remove();
    }
  };
}
