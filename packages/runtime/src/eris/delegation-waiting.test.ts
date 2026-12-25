// What a delegated task that has not started waits for (JN-04, #1511): its turn behind an earlier
// task, the person's yes on its baton, or their approval to change files. The row says it while
// it waits, never keeps it, and drops it once the task starts or ends.

import type { BridgeEvent } from "@endue-ai/bridge";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalAsk } from "../bridge/local-agent-types";
import { watchInput } from "./ask-input";
import { asksFor } from "./asks";
import { desk } from "./delegation-desk-test";

const SESSION = "5b1c2d3e-0000-4000-8000-000000000001";
const transcripts = {
  [SESSION]: { session: { title: "Group the notices" }, messages: [] },
};
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("what a delegated task waits for", () => {
  let d: ReturnType<typeof desk>;
  beforeEach(async () => {
    d = desk({ transcripts });
    await flush();
  });
  afterEach(() => {
    for (const ask of asksFor(d.store).list()) asksFor(d.store).drop(ask.id);
  });

  it("waits its turn behind an earlier task, and not once it starts", async () => {
    await d.delegate(
      { agent: "claude", task: "Group the notices" },
      { agent: "codex", task: "Review the grouping", after: [1] },
    );
    await flush();
    expect(d.row("batch-1-1")).toMatchObject({ state: "running" });
    expect(d.row("batch-1-1")?.waiting).toBeUndefined();
    expect(d.row("batch-1-2")).toMatchObject({ state: "queued", waiting: "turn" });
    // A wait is the store's only: the kept rows never have it.
    const saved = vi.mocked(d.kept.save).mock.calls.flatMap(([tasks]) => tasks);
    expect(saved.some((task) => "waiting" in task)).toBe(false);
    d.local.end("run-1", { state: "done", text: "Grouped." });
    await flush();
    expect(d.row("batch-1-2")).toMatchObject({ state: "running" });
    expect(d.row("batch-1-2")?.waiting).toBeUndefined();
  });

  it("waits its turn while every place is taken", async () => {
    const five = Array.from({ length: 5 }, (_, i) => ({ agent: "claude", task: `Part ${i + 1}` }));
    await d.delegate(...five);
    await flush();
    expect(d.row("batch-1-4")?.waiting).toBeUndefined();
    expect(d.row("batch-1-5")).toMatchObject({ state: "queued", waiting: "turn" });
  });

  it("waits for the person's yes on its baton while the hold is on", async () => {
    d = desk({ transcripts, settings: { "desk.eris.baton-hold": true } });
    await flush();
    await d.delegate(
      { agent: "claude", task: "Group the notices" },
      { agent: "codex", task: "Review the grouping", after: [1] },
    );
    await flush();
    d.local.end("run-1", { state: "done", text: "Grouped." });
    await flush();
    expect(d.row("batch-1-2")).toMatchObject({ state: "queued", waiting: "baton" });
    asksFor(d.store).list()[0]?.yes?.();
    await flush();
    expect(d.row("batch-1-2")).toMatchObject({ state: "running" });
    expect(d.row("batch-1-2")?.waiting).toBeUndefined();
  });

  it("a no to its baton stops it, and the wait goes with it", async () => {
    d = desk({ transcripts, settings: { "desk.eris.baton-hold": true } });
    await flush();
    await d.delegate(
      { agent: "claude", task: "Group the notices" },
      { agent: "codex", task: "Review the grouping", after: [1] },
    );
    await flush();
    d.local.end("run-1", { state: "done", text: "Grouped." });
    await flush();
    asksFor(d.store).list()[0]?.no?.();
    await flush();
    expect(d.row("batch-1-2")).toMatchObject({ state: "stopped" });
    expect(d.row("batch-1-2")?.waiting).toBeUndefined();
  });

  it("waits for the person's approval to change files, until its run starts", async () => {
    let yes = () => undefined as unknown;
    d.run.mockImplementationOnce((_id: string, args?: unknown) => {
      yes = () => d.local.bridge.ask({ ...(args as LocalAsk), access: "agent" });
      return new Promise(() => undefined);
    });
    await d.delegate({ agent: "claude", task: "Fix it", session: SESSION, changeFiles: true });
    await flush();
    expect(d.run).toHaveBeenCalledWith("desk.agents.work", expect.anything(), "agent:eris");
    expect(d.row("batch-1-1")).toMatchObject({ state: "queued", waiting: "approval" });
    yes();
    await flush();
    // Started, the row knows its run, whose steps say what it does (JN-02).
    expect(d.row("batch-1-1")).toMatchObject({ state: "running", runId: "run-1" });
    expect(d.row("batch-1-1")?.waiting).toBeUndefined();
  });
});

it("resumes dependencies once after a remote question", async () => {
  const d = desk();
  d.run.mockImplementationOnce(async () => ({
    state: "needsInput",
    message: "Which day?",
    conversationUrl: "https://endue.ai/agents/a/conversations/example",
  }));
  await d.delegate(
    { source: "endue", agent: "a", task: "Find schedule" },
    { agent: "codex", task: "Summarize", after: [1] },
  );
  await flush();
  expect(d.row("batch-1-2")?.state).toBe("queued");
  const asks = asksFor(d.store);
  let emit = (_: BridgeEvent) => {};
  const send = vi.fn(async () => ({ conversationId: "example", runId: "current" }));
  const off = watchInput(
    d.ctx,
    {
      onEvent: (listen) => {
        emit = listen;
        return () => {};
      },
      call: send as unknown as Parameters<typeof watchInput>[1]["call"],
    },
    asks,
  );
  await asks.list()[0]?.reply?.("Monday");
  expect(send).toHaveBeenCalledTimes(1);
  expect(d.row("batch-1-1")?.state).toBe("running");
  const event = {
    event: "studio.chat.event" as const,
    data: {
      kind: "completed" as const,
      conversationId: "example",
      runId: "current",
      text: "Monday meeting",
    },
  };
  emit({ ...event, data: { ...event.data, runId: "stale" } });
  expect(d.row("batch-1-2")?.state).toBe("queued");
  emit(event);
  emit(event);
  off();
  await flush();
  expect(d.local.bridge.ask).toHaveBeenCalledTimes(1);
  expect(d.local.bridge.ask.mock.calls[0]?.[0].prompt).toContain("Monday meeting");
});

it("frees four approval slots and limits concurrent work after approval", async () => {
  const d = desk({ settings: { "desk.eris.baton-hold": true } });
  await d.delegate(
    { agent: "claude", task: "Plan" },
    ...[1, 2, 3, 4].map((i) => ({ agent: "codex", task: `Review ${i}`, after: [1] })),
  );
  await flush();
  d.local.end("run-1", { state: "done", text: "Plan ready" });
  await flush();
  await d.delegate({ agent: "claude", task: "Independent read" });
  await flush();
  expect(d.row("batch-2-1")?.state).toBe("running");
  const pending = asksFor(d.store).list();
  expect(pending).toHaveLength(4);
  for (const ask of pending) ask.yes?.();
  await flush();
  expect(d.store.get().helpers.filter((r) => r.state === "running")).toHaveLength(4);
  d.local.end("run-2", { state: "done", text: "Read" });
  await flush();
  expect(d.local.bridge.ask).toHaveBeenCalledTimes(6);
});
