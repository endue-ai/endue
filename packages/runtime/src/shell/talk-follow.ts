/**
 * Following an endue agent's run for a line the talk line sent it (ADR 0775, ADR 0797): its own
 * run only, since endue AI stops a run still going in the conversation when a new line starts one
 * (ADR 0793); while it works, what it has written and the tools it used, kept for its bubble at
 * most once a second; then how it ends: its answer, what it asks (with the question's card when the
 * desk can show it), or why it failed. A line answered on its bubble is followed again, from the
 * run the answer resumes.
 */
import type { StudioChatEventData, StudioWork } from "@endue-ai/bridge";
import type { StudioThreadBridge } from "../bridge/types";
import { endOf, latest, type SendCtx, settle, tail } from "./talk-sends";

/** How often what the agent writes while it works reaches its bubble. */
export const LIVE_MS = 1000;

export interface Follow {
  /** The conversation is known now (a new one's id came back): take what came before it. */
  known(conversationId: string): void;
  off(): void;
}

/** Follow the run of the line sent at `at` to agent `view`, in `conversationId` once known. */
export function follow(
  ctx: SendCtx,
  view: string,
  at: number,
  thread: Pick<StudioThreadBridge, "onEvent">,
  conversationId?: string,
): Follow {
  let mine = conversationId;
  /** The run this line started, once it says so. */
  let run: string | undefined;
  const early: StudioChatEventData[] = [];
  let written = "";
  let work: StudioWork | undefined;
  let flush: (() => void) | undefined;
  let unhear: (() => void) | undefined;
  const off = () => {
    unhear?.();
    flush?.();
    flush = undefined;
  };
  const keep = () => {
    flush ??= ctx.ticker.after(LIVE_MS, () => {
      flush = undefined;
      if (!latest(ctx, view, at)) return;
      settle(ctx, view, at, {
        ...(written ? { live: tail(written) } : {}),
        ...(work ? { work } : {}),
      });
    });
  };
  const hear = (e: StudioChatEventData) => {
    // A newer line to the agent took its place: this one is no longer followed.
    if (!latest(ctx, view, at)) {
      off();
      return;
    }
    if (!mine) return void early.push(e);
    if (e.conversationId !== mine) return;
    // Another run of the conversation, such as the one this line took over, which endue AI
    // stops as this one starts: what it says is not this line's. An end before any run started
    // (endue AI refused the line) names none, and is this line's.
    if (e.runId) {
      if (e.kind === "started" && !run) {
        run = e.runId;
        settle(ctx, view, at, { chatRun: run });
      }
      if (e.runId !== run) return;
    }
    if (e.kind === "delta" && e.text) {
      written += e.text;
      keep();
      return;
    }
    if (e.kind === "work" && e.work) {
      work = e.work;
      keep();
      return;
    }
    const end = endOf(e.kind, e.text, e.message, ctx.store.get().lang);
    if (!end) return;
    off();
    settle(ctx, view, at, {
      ...end,
      ...(e.kind === "needsInput" && e.question ? { question: e.question } : {}),
    });
  };
  unhear = thread.onEvent(hear);
  return {
    known(conversationId) {
      mine = conversationId;
      for (const e of early.splice(0)) hear(e);
    },
    off,
  };
}
