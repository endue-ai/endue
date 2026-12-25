// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import type { RunWatcher } from "../commands";
import { defineLocalAgentCommands } from "../system/local-agent-commands";
import { desk } from "./delegation-desk-test";
import { spokenAnswer } from "./spoken";
import { spokenPair } from "./spoken-pair";
import { mountTurns } from "./turn";

const line =
  "코덱스에게 1부터 200까지 제곱표 만들기, 클로드에게 1부터 200까지 세제곱표 만들기를 동시에 맡겨.";
const tick = () => new Promise((r) => setTimeout(r, 0));

it("keeps each spoken assignment with its named worker in either order", () => {
  expect(spokenPair(line)).toEqual([
    { agent: "codex", source: "local", task: "1부터 200까지 제곱표 만들기" },
    { agent: "claude", source: "local", task: "1부터 200까지 세제곱표 만들기" },
  ]);
  expect(
    spokenPair("Claude 한테는 서울 소개하기 Codex 한테는 부산 소개하기 동시에 맡겨 줘"),
  ).toEqual([
    { agent: "claude", source: "local", task: "서울 소개하기" },
    { agent: "codex", source: "local", task: "부산 소개하기" },
  ]);
});

it.each([
  "코덱스한테 책 요약하기 클로드한테는 앞 결과 번역하기 동시에 맡겨",
  "코덱스에게 보고하기 코덱스에게 계산하기 동시에 맡겨",
  "코덱스에게 검토하기 클로드에게 확인하기 순서대로 맡겨",
  "코덱스에게 검토하기 클로드에게 확인하기 동시에 맡기지 마",
  "코덱스에게 메일 보내기 클로드에게 파일 삭제하기 동시에 맡겨",
  "코덱스에게 검토하기 클로드에게 검토하기 동시에 맡겨",
  "코덱스에게 검토하기 클로드에게 정리하기 클로드에게 번역하기 동시에 맡겨",
  "코덱스에게 연산하기 동시에 맡겨",
  "코덱스에게 한글 요약하기 클로드에게 그걸 영어로 번역하기 동시에 맡겨",
  "코덱스에게 서울 소개하기 클로드에게 부산 소개하기 둘 다 영어로 번역하기 동시에 맡겨",
  "코덱스 작업을 파란색을 영어로 번역하기로 바꿔",
])("leaves other or ambiguous speech to the usual route: %s", (words) => {
  expect(spokenPair(words)).toBeUndefined();
});

function setup(localOnly = false) {
  const d = desk();
  d.store.set({ lang: "ko" });
  const watchers = new Set<RunWatcher>();
  const commands = d.ctx.runtime.commands;
  commands.watchRuns = (watch) => {
    watchers.add(watch);
    return () => watchers.delete(watch);
  };
  const say = vi.fn(async () => ({ text: "normal" }));
  Object.assign(d.ctx.bridge.brain, { say });
  Object.assign(d.ctx, { wall: Date.now, eris: { setState: vi.fn() } });
  defineLocalAgentCommands(d.ctx);
  const calls = vi.fn(async (id: string, args?: unknown, caller?: string) => {
    if (id === "desk.brain.list") return { localOnly };
    if (caller !== "agent:eris") throw Error("missing agent identity");
    const after = [...watchers].map((w) => w({ id, args, caller }));
    const result = await d.invoke(id, args);
    for (const hear of after) hear?.(result);
    return result;
  });
  commands.run = calls;
  const turns = mountTurns(d.ctx);
  const speak = spokenAnswer(d.ctx, {
    said: { began: vi.fn() },
    soul: { stop: vi.fn() },
    errands: { step: vi.fn(), finish: vi.fn() },
    turns,
  });
  return { ...d, turns, say, speak, calls };
}

it("tracks two workers from the first spoken turn and changes only one through the real command handlers", async () => {
  const d = setup();
  await d.speak(line);
  await tick();
  expect(d.say).not.toHaveBeenCalled();
  expect(d.local.bridge.ask.mock.calls.map(([a]) => a.agent)).toEqual(["codex", "claude"]);
  for (const [ask] of d.local.bridge.ask.mock.calls) expect(ask.prompt).toContain("채팅");
  expect(d.store.get().erisTasks[0]).toMatchObject({ spoken: true, batches: ["batch-1"] });
  await d.speak("코덱스 작업을 파란색을 영어로 번역하기로 바꿔");
  expect(d.local.bridge.stop.mock.calls).toEqual([["run-1"]]);
  expect(d.local.bridge.ask).toHaveBeenCalledTimes(2);
  d.local.end("run-1", { state: "stopped", text: "obsolete" });
  await tick();
  expect(d.local.bridge.ask.mock.calls[2]?.[0]).toMatchObject({
    agent: "codex",
    effort: "low",
    access: "read-only",
    prompt: expect.stringContaining("파란색"),
  });
  expect(d.row("batch-1-1")?.runId).toBe("run-3");
  expect(d.row("batch-1-2")?.runId).toBe("run-2");
  d.local.end("run-3", { state: "done", text: "blue" });
  d.local.end("run-2", { state: "done", text: "8000000" });
  await tick();
  expect(d.row("batch-1-1")?.text).toBe("blue");
  expect(d.row("batch-1-2")?.text).toBe("8000000");
  expect(d.store.get().erisTasks[0]?.state).toBe("done");
  d.turns.dispose();
});

it("does not send a direct pair when external brains are disabled", async () => {
  const d = setup(true);
  await d.speak(line);
  expect(d.say).toHaveBeenCalledOnce();
  expect(d.local.bridge.ask).not.toHaveBeenCalled();
  d.turns.dispose();
});

it("reports a refused handoff without a second attempt through the brain", async () => {
  const d = setup();
  d.calls.mockResolvedValueOnce({ localOnly: false }).mockRejectedValueOnce(Error("denied"));
  expect(await d.speak(line)).toMatchObject({ reason: "failed" });
  expect(d.say).not.toHaveBeenCalled();
  expect(d.local.bridge.ask).not.toHaveBeenCalled();
  d.turns.dispose();
});
