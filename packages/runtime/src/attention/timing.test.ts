// Acceptance tests of #1312: "그땐 말하지 마" / "not now" right after she spoke first keeps a timing
// note with that moment and she says she will wait at such moments; "왜 지금 말했어?" answers which
// signals were clear when she spoke and which this computer cannot tell. Other lines, or lines long
// after she spoke, go on to Eris.
import type { AttentionNote, AttentionState, BridgeClient } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { emptyState, Store } from "../shell/state";
import { Attention, OPEN } from "./state";
import { answerTiming, TIMING_MS, timingOf } from "./timing";

const T = Date.UTC(2026, 11, 12, 10, 0, 0);

function desk(lang: "ko" | "en" = "ko", state: AttentionState = OPEN) {
  const attention = new Attention();
  const calls: { method: string; params: unknown }[] = [];
  const note: AttentionNote = { at: "", saidAt: "", signals: [] };
  const core = {
    call: vi.fn(async (method: string, params: unknown) => {
      calls.push({ method, params });
      return { note };
    }),
    onEvent: () => () => {},
  };
  attention.reach(core as unknown as Pick<BridgeClient, "call">);
  attention.take(state);
  let now = T;
  const ctx = { attention, store: new Store(emptyState(lang)), wall: () => now };
  return {
    attention,
    calls,
    ctx,
    later: (ms: number) => {
      now += ms;
    },
  };
}

describe("timing notes", () => {
  it('"not now" right after she spoke first keeps a note', async () => {
    const d = desk();
    expect(answerTiming(d.ctx, "그땐 말하지 마")).toBeUndefined();
    d.attention.spoke("빌드가 끝났어요.", T);
    d.later(30_000);
    expect(answerTiming(d.ctx, "오늘 날씨 어때?")).toBeUndefined();
    const answered = answerTiming(d.ctx, "그땐 말하지 마");
    expect(answered).toBeDefined();
    expect(await answered).toBe("알겠어요. 이럴 때는 먼저 말하지 않을게요.");
    expect(d.calls).toEqual([
      {
        method: "attention.note",
        params: { saidAt: new Date(T).toISOString(), line: "빌드가 끝났어요." },
      },
    ]);
    // Once noted, the same words again go on to Eris.
    expect(answerTiming(d.ctx, "그땐 말하지 마")).toBeUndefined();

    for (const words of ["지금은 말하지 마.", "Not now", "not now, please", "그럴 땐 말 걸지 마"])
      expect(timingOf(words), words).toBe("not-now");
    for (const words of [
      "말하지 마 이 얘기는 메일에 쓰지 마",
      "이런 건 말하지 마",
      "지금 몇 시야?",
    ])
      expect(timingOf(words), words).toBeUndefined();

    const en = desk("en");
    en.attention.spoke("The build is done.", T);
    en.later(TIMING_MS + 1);
    expect(answerTiming(en.ctx, "not now"), "too late").toBeUndefined();
    en.attention.spoke("A review came in.", T + TIMING_MS + 1);
    expect(await answerTiming(en.ctx, "not now")).toBe(
      "Got it. I won't speak first at moments like this.",
    );
  });

  it('"why now?" gets the reason', async () => {
    const state: AttentionState = { ...OPEN, unknown: ["speaking"], output: "speakers" };
    const d = desk("ko", state);
    expect(answerTiming(d.ctx, "왜 지금 말했어?")).toBeUndefined();
    d.attention.spoke("빌드가 끝났어요.", T);
    d.later(60_000);
    const why = await answerTiming(d.ctx, "왜 지금 말했어?");
    expect(why).toContain("회의·통화 없음");
    expect(why).toContain("타자 멈춤");
    expect(why).not.toContain("말소리 없음");
    expect(why).toContain("누군가 말하는 중");
    expect(why).toContain("이 컴퓨터가 알 수 없어요");
    expect(d.calls).toEqual([]);

    const en = desk("en", { ...OPEN, active: ["meeting"], voice: false });
    en.attention.spoke("Your flight boards in 10 minutes.", T);
    const urgent = await answerTiming(en.ctx, "Why now?");
    expect(urgent).toContain("urgent");
    expect(urgent).toContain("In a meeting or call");
    expect(timingOf("why did you say that?")).toBe("why-now");
    expect(timingOf("왜 말했어")).toBe("why-now");
  });
});
