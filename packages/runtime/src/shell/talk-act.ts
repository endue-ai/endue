/**
 * What the person does on a line's bubble while its agent works or asks (ADR 0797). Stop ends the
 * run: a local agent's through `desk.agents.stop`, an endue agent's through `studio.chat.stop`; the
 * bubble goes with it, since the person ended it. What an endue agent asks is answered on the
 * bubble as its window's card answers it (ADR 0729): an approval's two buttons, a short choice of
 * one, or words the person typed (`studio.chat.answer`). The bubble then shows the run that answer
 * resumes, followed as the line's own (`talk-follow.ts`); an answer that could not leave keeps the
 * question, with why.
 */
import type { StudioQuestion } from "@endue-ai/bridge";
import type { StudioReply } from "../bridge/types";
import { whyOf } from "../gesture";
import { typed } from "../surface/endue/thread/ask";
import { agentOfView } from "./agent-ref";
import { follow } from "./talk-follow";
import { drop, latest, messageId, put, type SendCtx, sendOf, settle } from "./talk-sends";

/** The most options a choice may have to be answered by the bubble's buttons. */
export const MAX_CHOICES = 4;

/** One of the bubble's answer buttons. */
export interface Choice {
  value: string;
  label: string;
  /** The approval's yes, or the option the agent recommends. */
  primary?: boolean;
}

type Answer = Omit<StudioReply, "agentId" | "conversationId" | "messageId">;

/**
 * The buttons a question shows on the bubble: an approval's two (never "always", which its window
 * asks), or a choice of one with a few options; none for any other card, which is answered in
 * words or in the agent's window.
 */
export function choicesOf(q: StudioQuestion): Choice[] {
  if (q.kind === "approval") {
    if (!q.approve || !q.safe) return [];
    const label = (value: string) => q.options.find((o) => o.value === value)?.label ?? value;
    return [
      { value: q.approve, label: label(q.approve), primary: true },
      { value: q.safe, label: label(q.safe) },
    ];
  }
  if (q.kind !== "choice" || q.multi || q.steps?.length) return [];
  if (q.options.length === 0 || q.options.length > MAX_CHOICES) return [];
  return q.options.map((o) => ({
    value: o.value,
    label: o.label,
    ...(o.value === q.recommended ? { primary: true } : {}),
  }));
}

/** Whether words answer the question: a text question's, or a choice's "type your own". */
export const takesWords = (q: StudioQuestion): boolean =>
  q.kind === "text" || (q.kind === "choice" && !q.steps?.length);

/** Stop agent `view`'s run; false when there is none to stop. */
export async function stopSend(ctx: SendCtx, view: string): Promise<boolean> {
  const send = sendOf(ctx.store.get(), view);
  if (send?.state !== "working") return false;
  if (send.runId) await ctx.runtime.commands.run("desk.agents.stop", { runId: send.runId });
  else if (send.conversationId && send.chatRun && ctx.bridge.studio?.thread)
    await ctx.bridge.studio.thread.stop(send.conversationId, send.chatRun);
  else return false;
  drop(ctx, view, send.at);
  return true;
}

/** Answer what agent `view` asks with `value`, one of its card's (`choicesOf`). */
export function answerChoice(ctx: SendCtx, view: string, value: string): Promise<boolean> {
  const q = sendOf(ctx.store.get(), view)?.question;
  if (!q) return Promise.resolve(false);
  const label = choicesOf(q).find((c) => c.value === value)?.label ?? value;
  return answer(ctx, view, { correlationId: q.correlationId, selected: value }, label);
}

/** Answer what agent `view` asks in the person's own words. */
export function answerTyped(ctx: SendCtx, view: string, words: string): Promise<boolean> {
  const q = sendOf(ctx.store.get(), view)?.question;
  if (!q || !takesWords(q)) return Promise.resolve(false);
  return answer(ctx, view, typed(q, words), words);
}

async function answer(ctx: SendCtx, view: string, a: Answer, words: string): Promise<boolean> {
  const before = sendOf(ctx.store.get(), view);
  const thread = ctx.bridge.studio?.thread;
  const ref = agentOfView(view);
  const conversationId = before?.conversationId;
  if (before?.state !== "asks" || !conversationId || !thread || ref?.kind !== "endue") return false;
  const { at } = before;
  // The question folds and the run it resumes shows at once: its first steps may arrive before
  // the answer is acknowledged.
  settle(ctx, view, at, {
    state: "working",
    line: words,
    round: (before.round ?? 0) + 1,
    since: ctx.ticker.now(),
    said: undefined,
    text: undefined,
    took: undefined,
    question: undefined,
    chatRun: undefined,
    answerFailed: undefined,
  });
  const followed = follow(ctx, view, at, thread, conversationId);
  try {
    await thread.answer({ agentId: ref.id, conversationId, messageId: messageId(), ...a });
    return true;
  } catch (error) {
    followed.off();
    if (latest(ctx, view, at)) put(ctx, { ...before, answerFailed: whyOf(error) });
    return false;
  }
}
