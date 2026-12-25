/**
 * A line the talk line sends straight to the agent chosen for it (ADR 0775), with no window opened:
 * to a local agent, its run (`desk.agents.ask`, with ADR 0099's approval); to an endue agent, its
 * latest conversation on endue AI (`studio.chat.send`), a new one when it has none, followed until
 * the run ends. What the agent answered shows beside its face (`agent-said.ts`): the latest line to
 * each agent is kept in `agentSends` until the next one, or until the person opens it. A line
 * follows its own run only: endue AI stops a run still going in the conversation when a new line
 * starts one, and that run's end is not this line's (ADR 0793). A line that replies to an answer
 * (`talk-reply.ts`) goes where that answer is: its session, or its conversation (ADR 0796).
 */

import { isCancelled, whyOf } from "../gesture";
import { agentConversations } from "../surface/endue/thread/side";
import type { AgentRef } from "./agent-ref";
import type { DeskState } from "./state";
import { answerTyped, takesWords } from "./talk-act";
import { follow } from "./talk-follow";
import { takeReply } from "./talk-reply";
import {
  type SendCtx as Ctx,
  drop,
  endOf,
  messageId,
  put,
  saidIdOf,
  sendOf,
  settle,
} from "./talk-sends";

export type { AgentSend } from "./talk-sends";

/** The command that hands a line to a local agent. */
const ASK = "desk.agents.ask";

/**
 * The endue agent's conversation a line continues: the one its window opens on, its most recently
 * active of its own (`agentConversations`), if it has one.
 */
function latestChat(s: DeskState, agentId: string): string | undefined {
  const { pinned, recent } = agentConversations(s.endue.conversations, agentId);
  const at = (c: (typeof recent)[number]) => c.lastMessageAt ?? c.updatedAt;
  return [...pinned, ...recent].sort((a, b) => at(b).localeCompare(at(a)))[0]?.id;
}

/** Send `text` to agent `ref` straight away; false when it could not leave. */
export async function sendToAgent(ctx: Ctx, ref: AgentRef, text: string): Promise<boolean> {
  const line = text.trim();
  const at = ctx.ticker.now();
  const reply = takeReply(ctx, ref.view);
  // A reply to what the agent asks, which takes words, answers it: the run it stopped on goes on
  // (ADR 0797).
  const asked = sendOf(ctx.store.get(), ref.view);
  if (
    reply &&
    asked?.question &&
    reply.id === saidIdOf(asked, "asks") &&
    takesWords(asked.question)
  )
    return answerTyped(ctx, ref.view, line);
  put(ctx, { view: ref.view, line, state: "working", at });
  try {
    if (ref.kind === "local") await toLocal(ctx, ref, line, at, reply?.sessionId);
    else if (ref.kind === "endue") await toEndue(ctx, ref, line, at, reply?.conversationId);
    else throw new Error("This agent is written to in its window.");
    return true;
  } catch (error) {
    // The person backed out of the approval: nothing was sent, so nothing shows.
    if (isCancelled(error)) drop(ctx, ref.view, at);
    else settle(ctx, ref.view, at, { state: "failed", said: whyOf(error, ASK) });
    return false;
  }
}

async function toLocal(
  ctx: Ctx,
  ref: AgentRef,
  line: string,
  at: number,
  sessionId?: string,
): Promise<void> {
  const run = (await ctx.runtime.commands.run(ASK, {
    agent: ref.id,
    prompt: line,
    ...(sessionId ? { sessionId } : {}),
  })) as { runId?: string; sessionId?: string } | undefined;
  // How the run stands is read from the desk's runs, which its events keep.
  settle(ctx, ref.view, at, {
    ...(run?.runId ? { runId: run.runId } : {}),
    ...(run?.sessionId ? { sessionId: run.sessionId } : {}),
  });
}

async function toEndue(
  ctx: Ctx,
  ref: AgentRef,
  line: string,
  at: number,
  following?: string,
): Promise<void> {
  const studio = ctx.bridge.studio;
  const thread = studio?.thread;
  if (!thread) {
    // An older host: a question of its own, in a new conversation.
    if (!studio?.ask) throw new Error("This desk cannot write to endue agents.");
    const answer = await studio.ask({ agentId: ref.id, question: line });
    settle(ctx, ref.view, at, {
      conversationId: answer.conversationId,
      ...endOf(answer.state, answer.text, answer.message, ctx.store.get().lang),
    });
    return;
  }
  const conversationId = following ?? latestChat(ctx.store.get(), ref.id);
  const followed = follow(ctx, ref.view, at, thread, conversationId);
  try {
    const sent = await thread.send({
      agentId: ref.id,
      ...(conversationId ? { conversationId } : {}),
      text: line,
      messageId: messageId(),
    });
    settle(ctx, ref.view, at, { conversationId: sent.conversationId });
    followed.known(sent.conversationId);
  } catch (error) {
    followed.off();
    throw error;
  }
}
