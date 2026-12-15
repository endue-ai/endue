// More work for a handed task, in words (CX-05, #1490, ADR 0764): a follow-up waits for the run
// and continues its session; a hand-over stops the first task and admits one for the other program
// with a baton, in its session for the same project when it has one.
import type { LocalAgentSession } from "@endue-ai/bridge";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { desk } from "./delegation-desk-test";

const SESSION = "5b1c2d3e-0000-4000-8000-000000000001";
const CODEX = "019a7f00-0000-4000-8000-000000000001";
const flush = () => vi.advanceTimersByTimeAsync(0);
const prompts = (d: ReturnType<typeof desk>) =>
  d.local.bridge.ask.mock.calls.map(([ask]) => ({
    agent: ask.agent,
    prompt: ask.prompt,
    sessionId: ask.sessionId,
  }));

describe("adding to a handed task", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("takes the words into a task that has not started", async () => {
    const d = desk();
    await flush();
    await d.delegate(
      { agent: "codex", task: "Plan it" },
      { agent: "claude", task: "Build it", after: [1] },
    );
    await flush();
    const said = await d.invoke("desk.eris.add-to-task", {
      id: "batch-1-2",
      text: "Keep the menu item",
    });
    expect(said).toEqual({ id: "batch-1-2", state: "queued", added: true });
    expect(d.row("batch-1-2")?.task).toBe("Build it\n\nThe person adds: Keep the menu item");
    d.local.end("run-1", { state: "done", text: "Done: planned" });
    await flush();
    expect(prompts(d)[1]?.prompt).toContain("The person adds: Keep the menu item");
  });

  it("gives a running task a follow-up in the session its run says, once the run ends", async () => {
    const d = desk();
    await flush();
    await d.delegate({ agent: "claude", task: "Fix the export" });
    await flush();
    d.local.say("run-1", SESSION);
    const receipt = await d.invoke("desk.eris.add-to-task", {
      id: "batch-1-1",
      text: "Fix the settings wording too",
    });
    expect(receipt).toMatchObject({ batch: "batch-2", tasks: [{ id: "batch-2-1" }] });
    expect(d.row("batch-2-1")).toMatchObject({
      state: "queued",
      follows: { task: "batch-1-1", how: "add" },
    });
    await flush();
    expect(d.local.bridge.ask).toHaveBeenCalledTimes(1);
    d.local.end("run-1", { state: "done", text: "Fixed.", sessionId: SESSION });
    await flush();
    // The same session knows the work: no baton, no replies, only the person's words.
    expect(prompts(d)[1]).toEqual({
      agent: "claude",
      prompt: "Fix the settings wording too",
      sessionId: SESSION,
    });
    expect(d.row("batch-2-1")?.session).toBe(SESSION);
  });

  it("stops a follow-up whose task was stopped", async () => {
    const d = desk();
    await flush();
    await d.delegate({ agent: "claude", task: "Fix the export", session: SESSION });
    await flush();
    await d.invoke("desk.eris.add-to-task", { id: "batch-1-1", text: "And the docs" });
    d.local.end("run-1", { state: "stopped" });
    await flush();
    expect(d.row("batch-2-1")?.state).toBe("stopped");
    expect(d.local.bridge.ask).toHaveBeenCalledTimes(1);
  });

  it("continues an ended task in its session with a new task", async () => {
    const d = desk();
    await flush();
    await d.delegate({ agent: "claude", task: "Fix the export", session: SESSION });
    await flush();
    d.local.end("run-1", { state: "done", text: "Fixed." });
    await flush();
    await d.invoke("desk.eris.add-to-task", { id: "batch-1-1", text: "Now the tests" });
    await flush();
    expect(prompts(d)[1]).toEqual({ agent: "claude", prompt: "Now the tests", sessionId: SESSION });
  });
});

describe("handing a task over to the other program", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const codexSession: LocalAgentSession = {
    id: CODEX,
    agent: "codex",
    title: "Plan the export",
    cwd: "/work/app",
    updatedAt: "2026-12-14T13:40:00Z",
  } as LocalAgentSession;

  it("stops the task and gives the rest to the other program in its session for the project, with a baton", async () => {
    const d = desk({
      transcripts: {
        [SESSION]: {
          session: { title: "Export", cwd: "/work/app" },
          messages: [
            { role: "user", text: "Fix the export" },
            { role: "tool", name: "Edit", text: "/work/app/src/export.ts" },
            { role: "assistant", text: "Halfway there." },
          ] as never,
        },
      },
      sessions: { codex: [codexSession] },
    });
    await flush();
    await d.delegate({
      agent: "claude",
      task: "Fix the export",
      session: SESSION,
      changeFiles: true,
    });
    await flush();
    const handed = d.invoke("desk.eris.hand-over", {
      id: "batch-1-1",
      to: "codex",
      text: "Keep the old menu",
      why: "Claude is out of limit.",
    });
    await flush();
    expect(d.local.bridge.stop).toHaveBeenCalledWith("run-1");
    d.local.end("run-1", { state: "stopped", text: "Halfway there." });
    await flush();
    await expect(handed).resolves.toMatchObject({
      batch: "batch-2",
      from: "batch-1-1",
      session: CODEX,
    });
    expect(d.row("batch-2-1")).toMatchObject({
      agent: "codex",
      session: CODEX,
      changeFiles: true,
      why: "Claude is out of limit.",
      follows: { task: "batch-1-1", how: "hand" },
    });
    const [, next] = d.local.bridge.ask.mock.calls.map(([ask]) => ask);
    expect(next).toMatchObject({ agent: "codex", sessionId: CODEX, access: "agent" });
    expect(next?.prompt).toContain("Fix the export");
    expect(next?.prompt).toContain("From Claude Code (task batch-1-1)");
    expect(next?.prompt).toContain("Files it changed: src/export.ts");
    expect(next?.prompt).toContain("The person adds:\n- Keep the old menu");
  });

  it("starts a new session when the other program has none for the project", async () => {
    const d = desk();
    await flush();
    await d.delegate({ agent: "codex", task: "Read the notes" });
    await flush();
    d.local.end("run-1", { state: "done", text: "Read." });
    await flush();
    await expect(
      d.invoke("desk.eris.hand-over", { id: "batch-1-1", to: "claude" }),
    ).resolves.not.toHaveProperty("session");
    await flush();
    expect(prompts(d)[1]).toMatchObject({ agent: "claude", sessionId: undefined });
    expect(prompts(d)[1]?.prompt).toContain("From Codex (task batch-1-1)");
  });

  it("refuses to hand a task to the program that has it", async () => {
    const d = desk();
    await flush();
    await d.delegate({ agent: "codex", task: "Read the notes" });
    await expect(d.invoke("desk.eris.hand-over", { id: "batch-1-1", to: "codex" })).rejects.toThrow(
      "already Codex's",
    );
  });
});
