// Lines the talk line sends straight to agents, on a test desk (talk-send.test.ts,
// talk-act.test.ts, talk-asks.test.ts): a local agent's ask, an endue agent's conversation whose
// run steps a test sends itself, its stop and its answers, on a clock that moves when told to.
import type { StudioChatEventData, StudioConversation } from "@endue-ai/bridge";
import { vi } from "vitest";
import { ManualClock } from "../clock";
import type { ShellCtx } from "./context";
import { emptyState, Store } from "./state";

export const CLAUDE = { kind: "local" as const, id: "claude", view: "local:claude" };
export const MIRA = { kind: "endue" as const, id: "a_mira", view: "endue-agent:a_mira" };

export const chat = (id: string, more: Partial<StudioConversation> = {}) =>
  ({
    id,
    agentId: "a_mira",
    status: "active",
    messageCount: 2,
    activity: "idle",
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    ...more,
  }) as StudioConversation;

/** A desk that sends to agents, at 1 000 ms on its ticker. */
export function talkDesk(conversations: StudioConversation[] = []) {
  const state = emptyState("en");
  const store = new Store({ ...state, endue: { ...state.endue, conversations } });
  const clock = new ManualClock();
  clock.advance(1_000);
  const run = vi.fn().mockResolvedValue({ runId: "r1", sessionId: "s-1", state: "working" });
  const listeners = new Set<(e: StudioChatEventData) => void>();
  const send = vi.fn().mockResolvedValue({ conversationId: "c_new", runId: "run1" });
  const stop = vi.fn().mockResolvedValue(undefined);
  const answer = vi.fn(async (reply: { conversationId: string }) => ({
    conversationId: reply.conversationId,
  }));
  const emit = (e: StudioChatEventData) => {
    for (const hear of [...listeners]) hear(e);
  };
  const ctx = {
    store,
    ticker: clock,
    runtime: { commands: { run } },
    bridge: {
      studio: {
        thread: {
          send,
          stop,
          answer,
          onEvent: (hear: (e: StudioChatEventData) => void) => {
            listeners.add(hear);
            return () => listeners.delete(hear);
          },
        },
      },
    },
  } as unknown as ShellCtx;
  const later = (ms: number) => clock.advance(ms);
  return { ctx, store, run, send, stop, answer, emit, listeners, later };
}
