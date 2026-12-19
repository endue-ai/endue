// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { desk } from "./delegation-desk-test";
import { spokenAnswer } from "./spoken";
import { trackTask } from "./tasks";
import { cutWork, WorkEar, workOf } from "./work-ear";

const flush = () => new Promise((r) => setTimeout(r, 0));

async function workers() {
  const d = desk();
  d.store.set({ lang: "ko", listening: true });
  const task = trackTask(d.store, "Prepare brief", true, () => 1);
  task.named("t1");
  await d.delegate(
    { agent: "codex", task: "Read mail" },
    { agent: "claude", task: "Read schedule" },
    { agent: "claude", task: "Combine", after: [1, 2] },
  );
  task.handed("batch-1");
  task.end({ text: "Receipt" });
  await flush();
  return d;
}

async function speak(d: Awaited<ReturnType<typeof workers>>, text: string) {
  const talk = { voiced: false, phase: "off" as const, cutIn: vi.fn() };
  const turns = {
    card: { running: () => false, at: () => "" },
    stop: vi.fn(),
    begin: vi.fn(),
  } as unknown as import("./turn").Turns;
  const work = workOf(d.ctx, talk, turns);
  let words = "";
  const mic = {
    words: true,
    live: true,
    bands: () => [0.3, 0.4, 0.5, 0.3, 0.4, 0.3, 0.4, 0.3, 0.2] as const,
    interim: () => words,
    close: async () => words,
  };
  const ear = new WorkEar(
    async () => mic,
    () => "ko",
    () => true,
  );
  ear.update(0, work);
  await flush();
  ear.update(100, work);
  words = text;
  const cut = ear.update(120, work) ?? ear.update(550, work);
  if (!cut) throw new Error("No active work ear");
  cutWork(d.ctx, talk, turns, cut);
  expect(turns.stop).not.toHaveBeenCalled();
  const answer = spokenAnswer(d.ctx, {
    turns,
    said: { began: vi.fn() },
    soul: { stop: vi.fn() },
    errands: { step: vi.fn(), finish: vi.fn() },
  });
  const reply = await answer(await cut.ear.close());
  expect(turns.begin).not.toHaveBeenCalled();
  return reply.text;
}

it("corrects one parallel assignment and keeps its neighbours running", async () => {
  const d = await workers();
  expect(d.local.bridge.ask).toHaveBeenCalledTimes(2);
  expect(await speak(d, "1번 코덱스 작업을 읽지 않은 메일만 요약으로 바꿔")).toBeTruthy();
  expect(d.local.bridge.stop.mock.calls).toEqual([["run-1"]]);
  expect(d.local.bridge.ask).toHaveBeenCalledTimes(2);
  d.local.end("run-1", { state: "stopped", text: "Obsolete answer" });
  await flush();
  expect(d.local.bridge.ask.mock.calls[2]?.[0]).toMatchObject({
    agent: "codex",
    access: "read-only",
    prompt: expect.stringContaining("읽지 않은 메일만 요약"),
  });
  d.local.end("run-2", { state: "done", text: "Monday schedule" });
  await flush();
  expect(d.local.bridge.ask).toHaveBeenCalledTimes(3);
  d.local.end("run-3", { state: "done", text: "Unread only" });
  await flush();
  const final = d.local.bridge.ask.mock.calls[3]?.[0].prompt;
  expect(final).toContain("Monday schedule");
  expect(final).toContain("Unread only");
  expect(final).not.toContain("Obsolete answer");
  expect(d.local.bridge.ask).toHaveBeenCalledTimes(4);
});

it("reserves a number through delegated work and stops only that line", async () => {
  const d = await workers();
  const next = trackTask(d.store, "Other request", true, () => 2);
  next.named("t2");
  expect(d.store.get().erisTasks.at(-1)?.n).toBe(2);
  await speak(d, "1번 멈춰");
  expect(d.local.bridge.stop.mock.calls).toEqual([["run-1"], ["run-2"]]);
  expect(d.row("batch-1-3")?.state).toBe("stopped");
  expect(d.store.get().erisTasks.at(-1)?.state).toBe("running");
});
