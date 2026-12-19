// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { updateHelper } from "./delegation";
import { desk } from "./delegation-desk-test";
import { spokenAnswer } from "./spoken";
import { Talk } from "./talk";
import { controlTask } from "./task-control";
import { trackTask } from "./tasks";
import { cutWork, WorkEar, workOf } from "./work-ear";

const flush = () => new Promise((r) => setTimeout(r, 0));

async function workers() {
  const d = desk();
  d.store.set({
    lang: "ko",
    listening: true,
    modes: d.store.get().modes.map((m) => ({
      ...m,
      eris: { ...m.eris, scope: { ...m.eris.scope, mic: "wake-word" } },
    })),
  });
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
  const reply = await answer(await talk.cutIn.mock.calls[0]?.[0].close());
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

it("uses the corrected number and asks before acting on two targets", async () => {
  const d = await workers();
  trackTask(d.store, "Other request", true, () => 2).named("t2");
  const stop = vi.fn(async () => true);
  Object.assign(d.ctx.bridge.brain, { stop });
  expect(await speak(d, "1번이랑 2번 멈춰.")).toContain("지정");
  expect(stop).not.toHaveBeenCalled();
  expect(d.local.bridge.stop).not.toHaveBeenCalled();
  await speak(d, "아니, 1번 말고 2번 멈춰.");
  expect(stop.mock.calls).toEqual([["t2"]]);
  expect(d.local.bridge.stop).not.toHaveBeenCalled();
});

it("routes a spoken global stop to the desk even when a task contains the same word", async () => {
  const d = await workers();
  trackTask(d.store, "전부 정리해", true, () => 2).named("t2");
  const stop = vi.fn(async () => true);
  Object.assign(d.ctx.bridge.brain, { stop });
  d.run.mockResolvedValueOnce(undefined);
  await speak(d, "전부 멈춰");
  expect(d.run).toHaveBeenCalledWith("desk.eris.stop-all");
  expect(stop).not.toHaveBeenCalled();
});

it("does not send a retracted target to a worker as part of the new instruction", async () => {
  const d = await workers();
  await speak(d, "1번 말고 2번 코덱스 작업을 일정 확인으로 바꿔");
  expect(d.local.bridge.stop).not.toHaveBeenCalled();
  await speak(d, "2번 말고 1번 코덱스 작업을 일정 확인으로 바꿔");
  expect(d.local.bridge.stop.mock.calls).toEqual([["run-1"]]);
  d.local.end("run-1", { state: "stopped" });
  await flush();
  expect(d.local.bridge.ask.mock.calls[2]?.[0].prompt).toContain("일정 확인");
  expect(d.local.bridge.ask.mock.calls[2]?.[0].prompt).not.toContain("말고");
});

it("excludes a late remote result from completion after an unconfirmed stop", async () => {
  const d = desk();
  const task = trackTask(d.store, "Schedule", true, () => 0);
  d.run.mockImplementationOnce(async () => ({
    state: "needsInput",
    message: "When?",
    conversationUrl: "https://endue.ai/agents/a/conversations/c",
  }));
  await d.delegate({ agent: "a", source: "endue", task: "Find schedule" });
  task.handed("batch-1");
  task.end({ text: "Receipt" });
  await flush();
  expect(await controlTask(d.ctx, "1번의 1번째 작업만 멈춰")).toContain("could not confirm");
  updateHelper(d.store, "batch-1-1", { state: "done", text: "Stale schedule" });
  expect(d.store.get().erisTasks[0]?.state).toBe("failed");
  expect(d.store.get().erisTasks[0]?.results).not.toContain("Stale schedule");
});

it("keeps a missing batch from turning its receipt into a success", () => {
  const d = desk();
  const task = trackTask(d.store, "Schedule", true, () => 0);
  task.handed("batch-1");
  task.end({ text: "Receipt" });
  expect(d.store.get().erisTasks[0]?.state).toBe("failed");
});

it("does not guess a worker or retry a late success after a cancellation race", async () => {
  const d = await workers();
  for (const words of ["1번 클로드 작업을 조회로 바꿔", "9번 멈춰", "잠깐 멈춰"]) {
    expect(await speak(d, words)).toBeTruthy();
    expect(d.local.bridge.stop).not.toHaveBeenCalled();
  }
  await speak(d, "아니 1번 코덱스 작업을 메일 확인으로 바꿔");
  d.local.end("run-1", { state: "done", text: "Obsolete" });
  d.local.end("run-2", { state: "done", text: "Monday" });
  await flush();
  expect(d.local.bridge.ask).toHaveBeenCalledTimes(2);
  expect(d.row("batch-1-3")?.state).toBe("failed");
  expect(d.store.get().erisTasks[0]?.state).toBe("failed");
});

it("a later stop cancels the pending replacement", async () => {
  const d = await workers();
  await speak(d, "1번 코덱스 작업을 월요일 메일로 바꿔");
  await speak(d, "1번 멈춰");
  d.local.end("run-1", { state: "stopped" });
  d.local.end("run-2", { state: "stopped" });
  await flush();
  expect(d.local.bridge.ask).toHaveBeenCalledTimes(2);
  expect(d.store.get().erisTasks[0]?.state).toBe("stopped");
});

it.each([
  "1번의 3번째 작업을 표로 정리하는 것으로 바꿔",
  "1번의 세 번째 작업을 표로 정리하는 것으로 바꿔",
])("replaces queued work in place, preserving the dependency for %s", async (line) => {
  const d = await workers();
  await speak(d, line);
  expect(d.local.bridge.stop).not.toHaveBeenCalled();
  expect(d.local.bridge.ask).toHaveBeenCalledTimes(2);
  d.local.end("run-2", { state: "done", text: "Calendar" });
  d.local.end("run-1", { state: "done", text: "Mail" });
  await flush();
  expect(d.local.bridge.ask.mock.calls[2]?.[0].prompt).toContain("표로 정리");
});

it("waits for the final recognition when a cut word arrives before the target", async () => {
  const d = await workers();
  const latest = trackTask(d.store, "Other", true, () => 3);
  latest.named("t2");
  const stop = vi.fn(async () => true);
  Object.assign(d.ctx.bridge.brain, { stop });
  const begin = vi.fn();
  const answer = vi.fn(
    spokenAnswer(d.ctx, {
      turns: { begin },
      said: { began: vi.fn() },
      soul: { stop: vi.fn() },
      errands: { step: vi.fn(), finish: vi.fn() },
    }),
  );
  const talk = new Talk({
    lang: () => "ko",
    openEar: async () => "none",
    answer,
    hearing: vi.fn(),
    typeInstead: vi.fn(),
    failed: vi.fn(),
    line: () => 0,
    voice: () => null,
    ack: () => null,
    setState: vi.fn(),
    hush: vi.fn(),
  });
  const turns = {
    card: { running: () => true, at: () => "" },
    stop: vi.fn(),
  } as unknown as import("./turn").Turns;
  let words = "";
  const ear = new WorkEar(
    async () => ({
      live: true,
      words: true,
      bands: (at) =>
        at < 550 ? [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1] : [0, 0, 0, 0, 0, 0, 0, 0, 0],
      interim: () => words,
      close: async () => words,
    }),
    () => "ko",
    () => true,
  );
  ear.update(0, "working");
  await flush();
  ear.update(100, "working");
  words = "아니";
  const cut = ear.update(120, "working");
  if (!cut) throw new Error("no cut");
  cutWork(d.ctx, talk, turns, cut);
  expect(turns.stop).not.toHaveBeenCalled();
  words = "아니, 1번 코덱스 작업을 이번 주 메일로 바꿔.";
  for (let t = 150; t <= 3000; t += 50) {
    talk.update(t);
    await Promise.resolve();
  }
  await flush();
  expect(answer.mock.calls[0]?.[0]).toBe(words);
  expect(d.local.bridge.stop.mock.calls).toEqual([["run-1"]]);
  expect(stop).not.toHaveBeenCalled();
  expect(begin).not.toHaveBeenCalled();
});

it("refuses to replay an active write and cannot claim a remote stop", async () => {
  const d = desk();
  const task = trackTask(d.store, "two jobs", true, () => 0);
  d.run.mockImplementationOnce(async () => ({
    state: "needsInput",
    message: "When?",
    conversationUrl: "https://endue.ai/agents/a/conversations/c",
  }));
  await d.delegate(
    { agent: "a", source: "endue", task: "Find schedule" },
    { agent: "codex", task: "Edit files", changeFiles: true, session: "s1" },
  );
  task.handed("batch-1");
  task.end({ text: "Receipt" });
  await flush();
  expect(await controlTask(d.ctx, "change task 1 codex to read only")).toContain(
    "could not confirm",
  );
  expect(d.local.bridge.ask).toHaveBeenCalledTimes(1);
  expect(await controlTask(d.ctx, "stop task 1")).toContain("could not confirm");
  expect(d.row("batch-1-1")?.state).toBe("needs_input");
});

it("uses only the latest revision if two corrections precede stop confirmation", async () => {
  const d = await workers();
  await speak(d, "1번 코덱스 작업을 받은 메일로 바꿔");
  await speak(d, "1번 코덱스 작업을 보낸 메일로 바꿔");
  expect(d.local.bridge.stop).toHaveBeenCalledTimes(1);
  d.local.end("run-1", { state: "stopped" });
  await flush();
  const prompt = d.local.bridge.ask.mock.calls[2]?.[0].prompt;
  expect(prompt).toContain("보낸 메일");
  expect(prompt).not.toContain("받은 메일");
});

it("distinguishes a spoken assignment ordinal from two unrelated request numbers", async () => {
  const d = await workers();
  await speak(d, "1번의 두 번째 작업만 멈춰");
  expect(d.local.bridge.stop.mock.calls).toEqual([["run-2"]]);
});

it("stops dependants of an uncancellable remote worker without disturbing a sibling", async () => {
  const d = desk();
  const task = trackTask(d.store, "three jobs", true, () => 0);
  d.run.mockImplementationOnce(async () => ({
    state: "needsInput",
    message: "When?",
    conversationUrl: "https://endue.ai/agents/a/conversations/c",
  }));
  await d.delegate(
    { agent: "a", source: "endue", task: "Schedule" },
    { agent: "codex", task: "Review", after: [1] },
    { agent: "claude", task: "Read mail" },
  );
  task.handed("batch-1");
  task.end({ text: "Receipt" });
  await flush();
  expect(await controlTask(d.ctx, "1번의 1번째 작업만 멈춰")).toContain("could not confirm");
  expect(d.row("batch-1-2")?.state).toBe("stopped");
  expect(d.row("batch-1-3")?.state).toBe("running");
  expect(d.local.bridge.stop).not.toHaveBeenCalled();
});
