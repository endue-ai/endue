/**
 * Acceptance tests of #1390: progress lines over other apps follow the one sharing rule (ADR 0632).
 * Her HUD talks to the veiled host, so while the screen is shared its progress row does not reach
 * the screen, the latest progress comes back after, and "keep showing" shows it while sharing.
 */
import type { AttentionState } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { Attention, OPEN } from "../attention/state";
import { veilHud } from "../attention/veil";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { Hud, type HudHost, type HudView } from "./hud";
import { mountProgress } from "./progress-mount";

const sharing: AttentionState = { ...OPEN, active: ["sharing"], voice: false, hud: false };

function desk() {
  const store = new Store(emptyState("ko"));
  let now = 0;
  const attention = new Attention();
  const shown: (HudView | null)[] = [];
  const host: HudHost = { show: (v) => shown.push(v), reset: () => {}, acts: () => () => {} };
  const clock = { now: () => now, after: () => () => {} };
  const hud = new Hud({ host: veilHud(host, attention), on: () => true, lang: () => "ko", clock });
  hud.tick("thinking", null);
  const ctx = {
    store,
    wall: () => now,
    ticker: { now: () => now },
    attention,
    runtime: { settings: { get: (_k: string, fallback?: unknown) => fallback } },
  } as unknown as ShellCtx;
  let tick = () => {};
  const { board } = mountProgress(ctx, {
    card: { running: () => true, at: () => undefined, progress: () => {} },
    hud,
    show: () => {},
    every: (_ms, run) => {
      tick = run;
      return () => {};
    },
  });
  board.begin(true);
  return {
    attention,
    board,
    /** The progress row of what the host shows last; null when it shows nothing. */
    last: () => {
      const view = shown.at(-1);
      return view === null ? null : (view?.progress?.text ?? "");
    },
    shown,
    at: (ms: number) => {
      now = ms;
      tick();
    },
  };
}

describe("progress lines while the screen is shared", () => {
  it("hide over other apps while sharing and come back with the latest after", () => {
    const d = desk();
    d.board.plan({ total: 3, done: 1, step: "메일 정리" });
    expect(d.last()).toBe("3개 중 1개 · 33% · 메일 정리");
    d.attention.take(sharing);
    expect(d.last()).toBeNull();
    const hidden = d.shown.length;
    d.board.plan({ total: 3, done: 2, step: "답장 쓰기" });
    d.at(9000);
    expect(d.shown).toHaveLength(hidden);
    d.attention.take(OPEN);
    expect(d.last()).toBe("3개 중 2개 · 67% · 답장 쓰기");
  });

  it('show while sharing when the person keeps them ("keep showing")', () => {
    const d = desk();
    d.attention.take({ ...sharing, hud: true });
    d.board.plan({ total: 2, done: 1, step: "정리" });
    expect(d.last()).toBe("2개 중 1개 · 50% · 정리");
  });
});
