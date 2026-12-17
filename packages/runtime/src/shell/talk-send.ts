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

import type { StudioChatEventData } from "@endue-ai/bridge";
import { erisText } from "../eris/copy";
import { isCancelled } from "../gesture";
import { agentConversations } from "../surface/endue/thread/side";
import { replyGist } from "../system/local-agent-answers";
import type { AgentRef } from "./agent-ref";
import type { ShellCtx } from "./context";
import type { DeskState } from "./state";
import { takeReply } from "./talk-reply";

/** A line sent straight to an agent, and how it stands. */
export interface AgentSend {
  view: string;
  line: string;
  state: "working" | "done" | "asks" | "failed";
  /** When it was sent, on the desk's ticker. */
  at: number;
  /** How long it took, once it ended. */
  took?: number;
  /** The reply's gist, what the agent asks, or why it failed. */
  said?: string;
  /** The whole reply, or the whole of what it asks or why it failed (ADR 0796). */
  text?: string;
  /** A local agent's run, whose state the desk's runs keep. */
  runId?: string;
  /** Where the answer is: the endue agent's conversation, or the local agent's session. */
  conversationId?: string;
  sessionId?: string;
}

type Ctx = Pick<ShellCtx, "store" | "ticker" | "runtime" | "bridge">;

/** A message id endue AI keeps one send of: letters and digits, 8 to 64. */
function messageId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `desk_${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Keep `send` as agent `send.view`'s latest. */
function put(ctx: Ctx, send: AgentSend): void {
  ctx.store.set((s) => ({
    agentSends: [...(s.agentSends ?? []).filter((x) => x.view !== send.view), send],
  }));
}

/** Change the line sent at `at` to its agent, if it is still its latest. */
function settle(ctx: Ctx, view: string, at: number, change: Partial<AgentSend>): void {
  const now = ctx.ticker.now();
  ctx.store.set((s) => ({
    agentSends: (s.agentSends ?? []).map((x) =>
      x.view === view && x.at === at
        ? {
            ...x,
            ...change,
            ...(change.state && change.state !== "working" ? { took: now - at } : {}),
          }
        : x,
    ),
  }));
}

/** The line of `text` that says what it came to, plain (`answer-gist.ts`). */
const firstLine = (text: string | undefined) =>
  replyGist({ state: "done", text: text ?? "" }) ?? (text ?? "").trim();

/** The longest answer kept for its bubble, as the core keeps a local run's. */
const KEPT = 8000;

/** The whole of `text` for the bubble opened in place, when there is any. */
const whole = (text: string | undefined) =>
  text?.trim() ? { text: text.length > KEPT ? `${text.slice(0, KEPT)}…` : text } : {};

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
  put(ctx, { view: ref.view, line, state: "working", at });
  try {
    if (ref.kind === "local") await toLocal(ctx, ref, line, at, reply?.sessionId);
    else if (ref.kind === "endue") await toEndue(ctx, ref, line, at, reply?.conversationId);
    else throw new Error("This agent is written to in its window.");
    return true;
  } catch (error) {
    // The person backed out of the approval: nothing was sent, so nothing shows.
    if (isCancelled(error)) drop(ctx, ref.view, at);
    else settle(ctx, ref.view, at, { state: "failed", said: reasonOf(error) });
    return false;
  }
}

/** Why a send failed, without the command or bridge method put before it. */
function reasonOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^[a-z][\w.-]*(?:\.[\w-]+)+: (?:[a-z_]+: )?/, "");
}

/** Forget the line sent at `at` to its agent. */
function drop(ctx: Ctx, view: string, at: number): void {
  ctx.store.set((s) => ({
    agentSends: (s.agentSends ?? []).filter((x) => !(x.view === view && x.at === at)),
  }));
}

/** Whether the line sent at `at` is still its agent's latest. */
const latest = (ctx: Ctx, view: string, at: number) =>
  (ctx.store.get().agentSends ?? []).some((x) => x.view === view && x.at === at);

async function toLocal(
  ctx: Ctx,
  ref: AgentRef,
  line: string,
  at: number,
  sessionId?: string,
): Promise<void> {
  const run = (await ctx.runtime.commands.run("desk.agents.ask", {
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
  let mine: string | undefined = conversationId;
  /** The run this line started, once it says so. */
  let run: string | undefined;
  const early: StudioChatEventData[] = [];
  const hear = (e: StudioChatEventData) => {
    // A newer line to the agent took its place: this one is no longer followed.
    if (!latest(ctx, ref.view, at)) {
      off();
      return;
    }
    if (!mine) return void early.push(e);
    if (e.conversationId !== mine) return;
    // Another run of the conversation, such as the one this line took over, which endue AI
    // stops as this one starts: what it says is not this line's. An end before any run started
    // (endue AI refused the line) names none, and is this line's.
    if (e.runId) {
      if (e.kind === "started") run ??= e.runId;
      if (e.runId !== run) return;
    }
    const end = endOf(e.kind, e.text, e.message, ctx.store.get().lang);
    if (end) {
      settle(ctx, ref.view, at, end);
      off();
    }
  };
  const off = thread.onEvent(hear);
  try {
    const sent = await thread.send({
      agentId: ref.id,
      ...(conversationId ? { conversationId } : {}),
      text: line,
      messageId: messageId(),
    });
    mine = sent.conversationId;
    settle(ctx, ref.view, at, { conversationId: sent.conversationId });
    for (const e of early.splice(0)) hear(e);
  } catch (error) {
    off();
    throw error;
  }
}

/** How a run's end reads beside the agent's face; none while it goes on. */
function endOf(
  kind: string,
  text: string | undefined,
  message: string | undefined,
  lang: DeskState["lang"],
): Partial<AgentSend> | undefined {
  if (kind === "completed" || kind === "done")
    return { state: "done", said: firstLine(text), ...whole(text) };
  if (kind === "needsInput") return { state: "asks", said: firstLine(message), ...whole(message) };
  if (kind === "failed" || kind === "interrupted")
    return { state: "failed", said: firstLine(message), ...whole(message) };
  // Its own run stopped: the person pressed Stop, or a line from elsewhere took it over.
  if (kind === "cancelled") return { state: "failed", said: erisText(lang, "agentSaid.stopped") };
  return undefined;
}
