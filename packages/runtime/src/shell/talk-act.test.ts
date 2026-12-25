// While an agent works on a line the talk line sent it, and when it asks (ADR 0797): what it writes
// and the tools it uses reach its bubble at most once a second; Stop ends its run; what an endue
// agent asks is answered on the bubble, with a button or in words, and the run the answer resumes
// is followed as the line's own.
import { BridgeCallError, type StudioQuestion } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { answerChoice, answerTyped, choicesOf, stopSend, takesWords } from "./talk-act";
import { CLAUDE, MIRA, talkDesk } from "./talk-fixtures";
import { LIVE_MS } from "./talk-follow";
import { sendToAgent } from "./talk-send";
import { saidIdOf } from "./talk-sends";

const APPROVAL: StudioQuestion = {
  correlationId: "call_1",
  kind: "approval",
  text: "Open a pull request from fix/session-expiry?",
  options: [
    { value: "approve", label: "Open the PR" },
    { value: "deny", label: "Not yet" },
  ],
  multi: false,
  approve: "approve",
  safe: "deny",
  always: true,
};

const CHOICE: StudioQuestion = {
  correlationId: "call_2",
  kind: "choice",
  text: "Which calendar?",
  options: [
    { value: "work", label: "Work" },
    { value: "home", label: "Home" },
  ],
  recommended: "work",
  multi: false,
  always: false,
};

describe("a line's bubble while its agent works", () => {
  it("keeps what an endue agent writes and the tools it used, at most once a second", async () => {
    const { ctx, store, emit, later } = talkDesk();
    await sendToAgent(ctx, MIRA, "why does login drop?");
    emit({ conversationId: "c_new", runId: "run1", kind: "started" });
    expect(store.get().agentSends).toMatchObject([{ state: "working", chatRun: "run1" }]);
    emit({ conversationId: "c_new", runId: "run1", kind: "delta", text: "Looking at " });
    emit({ conversationId: "c_new", runId: "run1", kind: "delta", text: "auth/session.ts" });
    const work = {
      phase: "running",
      attempted: 3,
      succeeded: 3,
      failed: 0,
      groups: [{ label: "Read a file", calls: 3, failed: 0 }],
    };
    emit({ conversationId: "c_new", runId: "run1", kind: "work", work });
    expect(store.get().agentSends[0]?.live, "not before a second has passed").toBeUndefined();
    later(LIVE_MS);
    expect(store.get().agentSends).toMatchObject([
      { state: "working", live: "Looking at auth/session.ts", work },
    ]);
    emit({ conversationId: "c_new", runId: "run1", kind: "completed", text: "The token expired." });
    const [done] = store.get().agentSends;
    expect(done).toMatchObject({ state: "done", said: "The token expired." });
    expect(done?.live).toBeUndefined();
    expect(done?.work).toBeUndefined();
  });

  it("stops an endue agent's run, and a local agent's, and the bubble goes with it", async () => {
    const { ctx, store, stop, run, emit } = talkDesk();
    await sendToAgent(ctx, MIRA, "write the report");
    expect(await stopSend(ctx, MIRA.view), "nothing to stop before its run started").toBe(false);
    emit({ conversationId: "c_new", runId: "run1", kind: "started" });
    expect(await stopSend(ctx, MIRA.view)).toBe(true);
    expect(stop).toHaveBeenCalledExactlyOnceWith("c_new", "run1");
    expect(store.get().agentSends).toEqual([]);
    await sendToAgent(ctx, CLAUDE, "refactor it");
    expect(await stopSend(ctx, CLAUDE.view)).toBe(true);
    expect(run).toHaveBeenLastCalledWith("desk.agents.stop", { runId: "r1" });
    expect(store.get().agentSends).toEqual([]);
  });
});

describe("what an endue agent asks, answered on its bubble", () => {
  it("shows an approval's two buttons and a short choice's options, never always", () => {
    expect(choicesOf(APPROVAL)).toEqual([
      { value: "approve", label: "Open the PR", primary: true },
      { value: "deny", label: "Not yet" },
    ]);
    expect(choicesOf(CHOICE)).toEqual([
      { value: "work", label: "Work", primary: true },
      { value: "home", label: "Home" },
    ]);
    expect(choicesOf({ ...CHOICE, multi: true })).toEqual([]);
    const many = ["a", "b", "c", "d", "e"].map((v) => ({ value: v, label: v }));
    expect(choicesOf({ ...CHOICE, options: many })).toEqual([]);
    expect(choicesOf({ ...CHOICE, kind: "plan" })).toEqual([]);
    expect(takesWords(CHOICE)).toBe(true);
    expect(takesWords({ ...CHOICE, kind: "text", options: [] })).toBe(true);
    expect(takesWords(APPROVAL)).toBe(false);
  });

  it("answers with a button and follows the run the answer resumes", async () => {
    const { ctx, store, answer, emit, later } = talkDesk();
    await sendToAgent(ctx, MIRA, "fix the login bug");
    emit({ conversationId: "c_new", runId: "run1", kind: "started" });
    emit({
      conversationId: "c_new",
      runId: "run1",
      kind: "needsInput",
      message: APPROVAL.text,
      question: APPROVAL,
    });
    expect(store.get().agentSends).toMatchObject([{ state: "asks", question: APPROVAL }]);
    later(5_000);
    expect(await answerChoice(ctx, MIRA.view, "approve")).toBe(true);
    expect(answer).toHaveBeenCalledExactlyOnceWith({
      agentId: "a_mira",
      conversationId: "c_new",
      correlationId: "call_1",
      selected: "approve",
      messageId: expect.stringMatching(/^desk_/),
    });
    const [working] = store.get().agentSends;
    expect(working).toMatchObject({
      state: "working",
      line: "Open the PR",
      round: 1,
      since: 6_000,
    });
    expect(working?.question).toBeUndefined();
    // The run the answer resumes is a new one, and its end is the line's.
    emit({ conversationId: "c_new", runId: "run2", kind: "started" });
    later(2_000);
    emit({ conversationId: "c_new", runId: "run2", kind: "completed", text: "PR #12 is open." });
    expect(store.get().agentSends).toMatchObject([
      { state: "done", said: "PR #12 is open.", took: 2_000 },
    ]);
  });

  it("answers in the person's words: a reply to what it asks, typed on the talk line", async () => {
    const { ctx, store, answer, send, emit } = talkDesk();
    await sendToAgent(ctx, MIRA, "book lunch");
    emit({ conversationId: "c_new", kind: "needsInput", message: "Which?", question: CHOICE });
    const asked = store.get().agentSends[0];
    if (!asked) throw new Error("no line");
    store.set({
      talkTo: MIRA.view,
      talkReply: { view: MIRA.view, id: saidIdOf(asked, "asks"), gist: "Which?" },
    });
    expect(await sendToAgent(ctx, MIRA, "the shared one")).toBe(true);
    expect(send, "no new line: the answer").toHaveBeenCalledTimes(1);
    expect(answer).toHaveBeenCalledWith(
      expect.objectContaining({ correlationId: "call_2", selected: "the shared one" }),
    );
    expect(store.get().agentSends).toMatchObject([{ state: "working", line: "the shared one" }]);
    expect(await answerTyped(ctx, MIRA.view, "again"), "nothing asks now").toBe(false);
  });

  it("keeps the question, with why, when the answer could not leave", async () => {
    const { ctx, store, answer, emit, listeners } = talkDesk();
    await sendToAgent(ctx, MIRA, "book lunch");
    emit({ conversationId: "c_new", kind: "needsInput", message: "Which?", question: CHOICE });
    answer.mockRejectedValueOnce(
      new BridgeCallError("studio.chat.answer", { code: "timeout", message: "30 s went by" }),
    );
    expect(await answerChoice(ctx, MIRA.view, "home")).toBe(false);
    expect(store.get().agentSends).toMatchObject([
      {
        state: "asks",
        question: CHOICE,
        answerFailed: "It did not answer in time. Try again in a moment.",
      },
    ]);
    expect(listeners.size, "not followed while it asks").toBe(0);
  });
});
