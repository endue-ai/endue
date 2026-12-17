// A line the talk line sends straight to an agent (ADR 0775): a local agent's run, or an endue
// agent's latest conversation, with no window opened; the agent's latest line is kept with how it
// stands, until the next line takes its place; it follows its own run, not one it took over.
import type { StudioChatEventData, StudioConversation } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { CommandError } from "../commands";
import type { ShellCtx } from "./context";
import { emptyState, Store } from "./state";
import { sendToAgent } from "./talk-send";

const CLAUDE = { kind: "local" as const, id: "claude", view: "local:claude" };
const MIRA = { kind: "endue" as const, id: "a_mira", view: "endue-agent:a_mira" };

const chat = (id: string, more: Partial<StudioConversation> = {}) =>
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

function setup(conversations: StudioConversation[] = []) {
  const state = emptyState("en");
  const store = new Store({ ...state, endue: { ...state.endue, conversations } });
  let now = 1_000;
  const run = vi.fn().mockResolvedValue({ runId: "r1", sessionId: "s-1", state: "working" });
  const listeners = new Set<(e: StudioChatEventData) => void>();
  const send = vi.fn().mockResolvedValue({ conversationId: "c_new", runId: "run1" });
  const emit = (e: StudioChatEventData) => {
    for (const hear of [...listeners]) hear(e);
  };
  const ctx = {
    store,
    ticker: { now: () => now },
    runtime: { commands: { run } },
    bridge: {
      studio: {
        thread: {
          send,
          onEvent: (hear: (e: StudioChatEventData) => void) => {
            listeners.add(hear);
            return () => listeners.delete(hear);
          },
        },
      },
    },
  } as unknown as ShellCtx;
  const later = (ms: number) => {
    now += ms;
  };
  return { ctx, store, run, send, emit, listeners, later };
}

describe("a line sent straight to an agent", () => {
  it("runs a local agent's ask and keeps its run, with no window", async () => {
    const { ctx, store, run } = setup();
    expect(await sendToAgent(ctx, CLAUDE, "  are you there? ")).toBe(true);
    expect(run).toHaveBeenCalledExactlyOnceWith("desk.agents.ask", {
      agent: "claude",
      prompt: "are you there?",
    });
    expect(store.get().agentSends).toEqual([
      {
        view: "local:claude",
        line: "are you there?",
        state: "working",
        at: 1_000,
        runId: "r1",
        sessionId: "s-1",
      },
    ]);
    expect(Object.values(store.get().wm.windows).flat()).toEqual([]);
  });

  it("says why a local ask failed, and shows nothing once the person backs out", async () => {
    const { ctx, store, run, later } = setup();
    run.mockImplementationOnce(async () => {
      later(800);
      throw new Error("desk.agents.ask: Not inside a trusted directory");
    });
    expect(await sendToAgent(ctx, CLAUDE, "test")).toBe(false);
    expect(store.get().agentSends).toMatchObject([
      { state: "failed", said: "Not inside a trusted directory", took: 800 },
    ]);
    run.mockRejectedValueOnce(new CommandError("cancelled", "declined"));
    expect(await sendToAgent(ctx, CLAUDE, "again")).toBe(false);
    expect(store.get().agentSends).toEqual([]);
  });

  it("continues an endue agent's most recently active conversation and follows its run", async () => {
    const { ctx, store, send, emit, listeners, later } = setup([
      chat("c_old", { lastMessageAt: "2026-12-10T00:00:00Z" }),
      chat("c_latest", { lastMessageAt: "2026-12-15T00:00:00Z" }),
      chat("c_space", { spaceId: "sp_1", lastMessageAt: "2026-12-16T00:00:00Z" }),
    ]);
    send.mockResolvedValueOnce({ conversationId: "c_latest", runId: "run1" });
    await sendToAgent(ctx, MIRA, "summarise my week");
    expect(send).toHaveBeenCalledExactlyOnceWith({
      agentId: "a_mira",
      conversationId: "c_latest",
      text: "summarise my week",
      messageId: expect.stringMatching(/^desk_[0-9a-f]{24}$/),
    });
    expect(store.get().agentSends).toMatchObject([
      { state: "working", conversationId: "c_latest" },
    ]);
    // Another conversation's end is not this line's.
    emit({ conversationId: "c_old", kind: "completed", text: "Old answer" });
    emit({ conversationId: "c_latest", kind: "delta", text: "Your" });
    expect(store.get().agentSends[0]?.state).toBe("working");
    later(2_400);
    emit({
      conversationId: "c_latest",
      kind: "completed",
      text: "**Your week**: 3 meetings.\nMore",
    });
    expect(store.get().agentSends).toMatchObject([
      {
        state: "done",
        said: "Your week: 3 meetings.",
        text: "**Your week**: 3 meetings.\nMore",
        took: 2_400,
      },
    ]);
    expect(listeners.size, "no longer followed once it ended").toBe(0);
  });

  it("starts a new conversation when it has none, and hears what came before the send answered", async () => {
    const { ctx, store, send, emit } = setup();
    send.mockImplementationOnce(async () => {
      emit({ conversationId: "c_new", kind: "needsInput", message: "Which calendar?" });
      return { conversationId: "c_new", runId: "run1" };
    });
    await sendToAgent(ctx, MIRA, "book lunch");
    expect(send.mock.calls[0]?.[0]).not.toHaveProperty("conversationId");
    expect(store.get().agentSends).toMatchObject([
      { state: "asks", said: "Which calendar?", conversationId: "c_new" },
    ]);
  });

  it("keeps only the latest line per agent", async () => {
    const { ctx, store, emit, listeners, later } = setup();
    await sendToAgent(ctx, MIRA, "first");
    later(10);
    await sendToAgent(ctx, MIRA, "second");
    expect(store.get().agentSends.map((x) => x.line)).toEqual(["second"]);
    emit({ conversationId: "c_new", kind: "failed", message: "Out of credits" });
    expect(store.get().agentSends).toMatchObject([{ line: "second", state: "failed" }]);
    expect(listeners.size).toBe(0);
  });

  it("follows its own run only: the run it took over is stopped, and that is not this line's end", async () => {
    // As on the Mac (12-17): a line to an agent still at work in its conversation. endue AI stops
    // the run still going as the new one starts; its stop reached the new line, which read
    // "failed · 0.8 s" with no reason while its own run went on.
    const { ctx, store, send, emit, listeners, later } = setup([
      chat("c_latest", { lastMessageAt: "2026-12-15T00:00:00Z", activity: "active" }),
    ]);
    send.mockResolvedValueOnce({ conversationId: "c_latest" });
    await sendToAgent(ctx, MIRA, "who are you?");
    later(800);
    emit({ conversationId: "c_latest", runId: "run_old", kind: "delta", text: "Still" });
    emit({ conversationId: "c_latest", runId: "run_old", kind: "cancelled" });
    expect(store.get().agentSends).toMatchObject([{ state: "working" }]);
    emit({ conversationId: "c_latest", runId: "run_new", kind: "started" });
    emit({ conversationId: "c_latest", runId: "run_old", kind: "failed", message: "Old run" });
    expect(store.get().agentSends).toMatchObject([{ state: "working" }]);
    later(6_600);
    emit({ conversationId: "c_latest", runId: "run_new", kind: "completed", text: "I am Mira." });
    expect(store.get().agentSends).toMatchObject([
      { state: "done", said: "I am Mira.", took: 7_400 },
    ]);
    expect(listeners.size).toBe(0);
  });

  it("says its own run was stopped, and why endue AI refused a line before any run started", async () => {
    const { ctx, store, emit } = setup();
    await sendToAgent(ctx, MIRA, "first");
    emit({ conversationId: "c_new", runId: "run_1", kind: "started" });
    emit({ conversationId: "c_new", runId: "run_1", kind: "cancelled" });
    expect(store.get().agentSends).toMatchObject([
      { state: "failed", said: "It stopped before it finished." },
    ]);
    await sendToAgent(ctx, MIRA, "second");
    emit({ conversationId: "c_new", kind: "failed", message: "Your credits ran out." });
    expect(store.get().agentSends).toMatchObject([
      { line: "second", state: "failed", said: "Your credits ran out." },
    ]);
  });

  it("does not send to an agent of the directory, which is written to in its window", async () => {
    const { ctx, store } = setup();
    const ref = { kind: "directory" as const, id: "ag_1", view: "agent:ag_1" };
    expect(await sendToAgent(ctx, ref, "hello")).toBe(false);
    expect(store.get().agentSends).toMatchObject([{ view: "agent:ag_1", state: "failed" }]);
  });

  it("sends a reply where the answer is: the local agent's session, the endue agent's conversation (ADR 0796)", async () => {
    const { ctx, store, run, send } = setup([
      chat("c_latest", { lastMessageAt: "2026-12-15T00:00:00Z" }),
    ]);
    store.set({
      talkTo: "local:claude",
      talkReply: { view: "local:claude", id: "send:1", gist: "Fixed", sessionId: "s-9" },
    });
    await sendToAgent(ctx, CLAUDE, "open a PR");
    expect(run).toHaveBeenCalledExactlyOnceWith("desk.agents.ask", {
      agent: "claude",
      prompt: "open a PR",
      sessionId: "s-9",
    });
    expect(store.get().talkReply, "it goes with one line").toBeNull();
    // Without one, a line starts where it always did.
    await sendToAgent(ctx, CLAUDE, "and another");
    expect(run).toHaveBeenLastCalledWith("desk.agents.ask", {
      agent: "claude",
      prompt: "and another",
    });
    store.set({
      talkTo: MIRA.view,
      talkReply: { view: MIRA.view, id: "send:2", gist: "3 meetings", conversationId: "c_week" },
    });
    send.mockResolvedValueOnce({ conversationId: "c_week", runId: "run9" });
    await sendToAgent(ctx, MIRA, "and next week?");
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ conversationId: "c_week" }));
    // A reply to another agent's answer, or with the line turned elsewhere, does not go with it.
    store.set({
      talkTo: "local:codex",
      talkReply: { view: "local:claude", id: "send:3", gist: "x", sessionId: "s-1" },
    });
    await sendToAgent(ctx, CLAUDE, "hi");
    expect(run).toHaveBeenLastCalledWith("desk.agents.ask", { agent: "claude", prompt: "hi" });
  });
});
