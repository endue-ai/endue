// Her spoken turn, counted: her day answered from her counts, a hands-free mark as a request's end
// (ADR 0666, #1319).
import { describe, expect, it, vi } from "vitest";
import type { TalkDeps } from "../eris/talk-types";
import { loadMetrics, saveMetrics } from "./count";
import { countTalk } from "./eris";
import { localDay, METRICS_KEY, type TallyState } from "./tally";

const T0 = new Date(2026, 11, 12, 15, 0).getTime();

function desk() {
  const kept = new Map<string, unknown>();
  const ctx = {
    wall: () => T0,
    store: { get: () => ({ lang: "ko" as const }) },
    bridge: {
      storage: {
        get: async (key: string) => kept.get(key),
        set: async (key: string, value: unknown) => void kept.set(key, value),
      },
    },
    runtime: { settings: { get: () => undefined } },
  };
  const answer = vi.fn(async () => ({ text: "네." }));
  const shown = vi.fn();
  const base: TalkDeps = {
    lang: () => "ko",
    openEar: async () => "none",
    answer,
    hearing: () => {},
    typeInstead: () => {},
    failed: () => {},
    line: () => 0,
    voice: () => null,
    setState: () => {},
    hush: () => {},
    shown,
  };
  const counts = async () => {
    await loadMetrics(ctx);
    await saveMetrics(ctx);
    return (kept.get(METRICS_KEY) as TallyState | undefined)?.days[localDay(T0)]?.counts ?? {};
  };
  return { deps: countTalk(ctx, base), answer, shown, counts };
}

describe("her spoken turn, counted", () => {
  it("answers how she did from her counts, and passes any other line on", async () => {
    const d = desk();
    expect((await d.deps.answer("오늘 어땠어?")).text).not.toBe("네.");
    expect(d.answer).not.toHaveBeenCalled();
    expect((await d.deps.answer("메일 확인해줘")).text).toBe("네.");
    expect(d.answer).toHaveBeenCalledWith("메일 확인해줘", undefined, undefined);
  });

  it("hands the answer so far and the line's voice on, so her reply is spoken as it streams", async () => {
    const d = desk();
    const soFar = vi.fn();
    const voice = new Int16Array([1, 2, 3]);
    await d.deps.answer("메일 확인해줘", soFar, voice);
    expect(d.answer).toHaveBeenCalledWith("메일 확인해줘", soFar, voice);
  });

  it("counts a hands-free command's mark as a request's end", async () => {
    const d = desk();
    d.deps.shown?.("메일을 열었어요.", "done");
    d.deps.shown?.("그 앱을 못 찾았어요.", "problem");
    expect(d.shown).toHaveBeenCalledTimes(2);
    expect(await d.counts()).toEqual({ "request.done": 1, "request.failed": 1 });
  });
});
