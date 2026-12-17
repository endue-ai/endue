/**
 * The lines the talk line sent straight to agents (ADR 0775), as the desk keeps them: the latest
 * line to each agent in `agentSends`, how it stands, and what its bubble shows of it while it works
 * (ADR 0797): what the agent has written so far, the tools it used, and the card of what it asks.
 * Sending is `talk-send.ts`; following an endue agent's run, `talk-follow.ts`; the bubble's Stop
 * and answers, `talk-act.ts`.
 */
import type { StudioQuestion, StudioWork } from "@endue-ai/bridge";
import { erisText } from "../eris/copy";
import { replyGist } from "../system/local-agent-answers";
import type { ShellCtx } from "./context";
import type { DeskState } from "./state";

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
  /** The endue agent's run this line follows, once it started: what Stop stops (ADR 0797). */
  chatRun?: string;
  /** What the endue agent has written so far while it works, its last part kept. */
  live?: string;
  /** The endue agent's work so far: the tools it used, grouped. */
  work?: StudioWork;
  /** What it asks, as its card shows it, when the desk can show it (ADR 0797). */
  question?: StudioQuestion;
  /** How many times the person answered it on its bubble: each answer resumes it anew. */
  round?: number;
  /** When its latest round began, on the desk's ticker, if not when it was sent. */
  since?: number;
  /** Why the person's answer could not leave, until they answer again. */
  answerFailed?: string;
}

export type SendCtx = Pick<ShellCtx, "store" | "ticker" | "runtime" | "bridge">;

/** A message id endue AI keeps one send of: letters and digits, 8 to 64. */
export function messageId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `desk_${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Agent `view`'s latest line, if any. */
export const sendOf = (s: Pick<DeskState, "agentSends">, view: string): AgentSend | undefined =>
  (s.agentSends ?? []).find((x) => x.view === view);

/**
 * Which answer of a line its bubble shows (`AgentSaid.id`), so seeing or putting it away holds for
 * that one alone: its answer, and each round of working and of asking (ADR 0797).
 */
export function saidIdOf(send: Pick<AgentSend, "at" | "round">, state: AgentSend["state"]): string {
  const base = `send:${send.at}`;
  if (state === "working" || state === "asks") return `${base}:${state}:${send.round ?? 0}`;
  return base;
}

/** Why a send or an answer failed, without the command or bridge method put before it. */
export function reasonOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^[a-z][\w.-]*(?:\.[\w-]+)+: (?:[a-z_]+: )?/, "");
}

/** Keep `send` as agent `send.view`'s latest. */
export function put(ctx: Pick<ShellCtx, "store">, send: AgentSend): void {
  ctx.store.set((s) => ({
    agentSends: [...(s.agentSends ?? []).filter((x) => x.view !== send.view), send],
  }));
}

/** Change the line sent at `at` to its agent, if it is still its latest. */
export function settle(
  ctx: Pick<ShellCtx, "store" | "ticker">,
  view: string,
  at: number,
  change: Partial<AgentSend>,
): void {
  const now = ctx.ticker.now();
  ctx.store.set((s) => ({
    agentSends: (s.agentSends ?? []).map((x) =>
      x.view === view && x.at === at
        ? {
            ...x,
            ...change,
            ...(change.state && change.state !== "working" ? { took: now - (x.since ?? at) } : {}),
          }
        : x,
    ),
  }));
}

/** Forget the line sent at `at` to its agent. */
export function drop(ctx: Pick<ShellCtx, "store">, view: string, at: number): void {
  ctx.store.set((s) => ({
    agentSends: (s.agentSends ?? []).filter((x) => !(x.view === view && x.at === at)),
  }));
}

/** Whether the line sent at `at` is still its agent's latest. */
export const latest = (ctx: Pick<ShellCtx, "store">, view: string, at: number) =>
  (ctx.store.get().agentSends ?? []).some((x) => x.view === view && x.at === at);

/** The line of `text` that says what it came to, plain (`answer-gist.ts`). */
export const firstLine = (text: string | undefined) =>
  replyGist({ state: "done", text: text ?? "" }) ?? (text ?? "").trim();

/** The longest answer kept for its bubble, as the core keeps a local run's. */
export const KEPT = 8000;

/** The whole of `text` for the bubble opened in place, when there is any. */
export const whole = (text: string | undefined) =>
  text?.trim() ? { text: text.length > KEPT ? `${text.slice(0, KEPT)}…` : text } : {};

/** The end of what an agent has written so far, at most KEPT. */
export const tail = (text: string) => (text.length > KEPT ? `…${text.slice(-KEPT)}` : text);

/** How a run's end reads beside the agent's face; none while it goes on. */
export function endOf(
  kind: string,
  text: string | undefined,
  message: string | undefined,
  lang: DeskState["lang"],
): Partial<AgentSend> | undefined {
  const over = { live: undefined, work: undefined };
  if (kind === "completed" || kind === "done")
    return { ...over, state: "done", said: firstLine(text), ...whole(text) };
  if (kind === "needsInput")
    return { ...over, state: "asks", said: firstLine(message), ...whole(message) };
  if (kind === "failed" || kind === "interrupted")
    return { ...over, state: "failed", said: firstLine(message), ...whole(message) };
  // Its own run stopped: a line from elsewhere took it over.
  if (kind === "cancelled")
    return { ...over, state: "failed", said: erisText(lang, "agentSaid.stopped") };
  return undefined;
}
