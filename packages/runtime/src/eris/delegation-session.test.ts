// A delegated task that continues a Claude Code or Codex session (CX-02, #1487): read-only through
// desk.agents.ask, changing files through desk.agents.work, one writer per session, and the row
// keeps the session its run works in.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { desk, found } from "./delegation-desk-test";

const SESSION = "5b1c2d3e-0000-4000-8000-000000000001";
const CODEX = "019a7f00-0000-4000-8000-000000000001";

const flush = () => vi.advanceTimersByTimeAsync(0);

describe("a delegated task that continues a session", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("asks read-only in the session's own folder, and keeps the session the run says", async () => {
    const d = desk();
    await flush();
    await d.delegate({ agent: "claude", task: "Why does it fail?", session: SESSION });
    await flush();
    expect(d.run).toHaveBeenCalledWith(
      "desk.agents.ask",
      { agent: "claude", prompt: "Why does it fail?", sessionId: SESSION },
      "agent:eris",
    );
    d.local.end("run-1", { state: "done", text: "A race." });
    await flush();
    expect(d.row("batch-1-1")).toMatchObject({
      state: "done",
      session: SESSION,
      sessionId: SESSION,
    });
  });

  it("forks a Codex session, and the row keeps the copy's session as soon as the run says it", async () => {
    const d = desk();
    await flush();
    await d.delegate({ agent: "codex", task: "Try streams", session: CODEX, fork: true });
    await flush();
    expect(d.run).toHaveBeenCalledWith(
      "desk.agents.ask",
      { agent: "codex", prompt: "Try streams", sessionId: CODEX, fork: true },
      "agent:eris",
    );
    d.local.say("run-1", "019a7f00-fork");
    await flush();
    expect(d.row("batch-1-1")).toMatchObject({ state: "running", sessionId: "019a7f00-fork" });
  });

  it("hands work that changes files to desk.agents.work, which the person approves", async () => {
    const d = desk();
    await flush();
    await d.delegate({ agent: "claude", task: "Fix it", session: SESSION, changeFiles: true });
    await flush();
    expect(d.run).toHaveBeenCalledWith(
      "desk.agents.work",
      { agent: "claude", prompt: "Fix it", sessionId: SESSION },
      "agent:eris",
    );
    expect(d.local.bridge.ask).toHaveBeenLastCalledWith(
      expect.objectContaining({ sessionId: SESSION, access: "agent" }),
    );
  });

  it("refuses a second writer of a session, but not a fork or a task that waits for the first", async () => {
    const d = desk();
    await flush();
    await d.delegate({ agent: "claude", task: "Fix it", session: SESSION, changeFiles: true });
    await flush();
    await expect(d.delegate({ agent: "claude", task: "Also", session: SESSION })).rejects.toThrow(
      /batch-1-1/,
    );
    await expect(
      d.delegate(
        { agent: "codex", task: "One", session: CODEX },
        { agent: "codex", task: "Two", session: CODEX },
      ),
    ).rejects.toThrow(/after/);
    await d.delegate(
      { agent: "codex", task: "One", session: CODEX },
      { agent: "codex", task: "Two", session: CODEX, after: [1] },
      { agent: "codex", task: "Copy", session: CODEX, fork: true },
    );
    // A run of the person's own in a session holds it too.
    const theirs = { runId: "r-9", agent: "codex", state: "running", sessionId: "019a7f00-mine" };
    d.store.set({ localRuns: [theirs as never] });
    await expect(
      d.delegate({ agent: "codex", task: "Go", session: "019a7f00-mine" }),
    ).rejects.toThrow(/r-9/);
  });

  it("refuses a session for a program the core does not run, and a fork that is not Codex's", async () => {
    const d = desk();
    await flush();
    await expect(d.delegate({ agent: "gemini", task: "Go", session: SESSION })).rejects.toThrow(
      /session/,
    );
    const endue = { source: "endue", agent: "helper", task: "Go", session: SESSION };
    await expect(d.delegate(endue)).rejects.toThrow(/session/);
    await expect(
      d.delegate({ agent: "claude", task: "Go", session: SESSION, fork: true }),
    ).rejects.toThrow(/fork/);
  });

  it("fails a session task when the program is not found, without starting anything", async () => {
    const d = desk({ agents: [found("claude", false)] });
    await flush();
    await d.delegate({ agent: "claude", task: "Go on", session: SESSION });
    await flush();
    expect(d.row("batch-1-1")).toMatchObject({ state: "failed" });
    expect(d.row("batch-1-1")?.text).toMatch(/not found/);
    expect(d.run).not.toHaveBeenCalled();
  });
});
