// A wake by her name is counted, and one whose line heard no words is a false wake (ADR 0665, #1319).
import { describe, expect, it, vi } from "vitest";
import { heyFor } from "../eris/hey-mount";
import type { Talk, TalkDeps } from "../eris/talk";
import { baseMode } from "../modes/profiles";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { loadMetrics, saveMetrics } from "./count";
import { localDay, METRICS_KEY, type TallyState } from "./tally";

const T0 = new Date(2026, 11, 12, 15, 0).getTime();
const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

function desk() {
  const store = new Store(emptyState("ko"));
  const eris = {
    scope: { folders: [], calendar: false, mail: false, mic: "wake-word" as const },
    manner: { interrupt: "attention-only" as const, voice: true, greeting: "" },
  };
  store.set({ listening: true, modes: [baseMode({ eris })], modeId: "base" });
  const kept = new Map<string, unknown>();
  let onWake: (() => void) | undefined;
  const capture = vi.fn(
    async (_frame: unknown, _ended: unknown, options?: { onWake?: () => void }) => {
      onWake = options?.onWake;
      return { captureId: "c", stop: async () => {} };
    },
  );
  const ctx = {
    store,
    wall: () => T0,
    ticker: { now: () => 0 },
    bridge: {
      audio: { capture, wake: { forget: async () => {}, learn: async () => true } },
      storage: {
        get: async (key: string) => kept.get(key),
        set: async (key: string, value: unknown) => void kept.set(key, value),
      },
    },
    runtime: {
      settings: {
        get: (key: string) => (key === "desk.eris.hey" ? true : undefined),
        set: () => {},
        onChange: () => () => {},
      },
      commands: { define: () => () => {} },
      notify: () => {},
    },
  } as unknown as ShellCtx;
  const talk = { phase: "off", toggle: vi.fn() } as unknown as Talk;
  const mount = heyFor(
    ctx,
    () => talk,
    () => {},
  );
  const deps = mount.counted({
    lang: () => "ko",
    openEar: async () => "none",
    answer: async () => ({ text: "" }),
    hearing: () => {},
    typeInstead: () => {},
    failed: () => {},
    line: () => 0,
    voice: () => null,
    setState: () => {},
    hush: () => {},
  } satisfies TalkDeps);
  /** Her ear closed on `text`, the line's final words. */
  const heard = (text: string) => deps.hearing(text, true);
  const counts = async () => {
    await loadMetrics(ctx);
    await saveMetrics(ctx);
    return (kept.get(METRICS_KEY) as TallyState | undefined)?.days[localDay(T0)]?.counts ?? {};
  };
  return { mount, ctx, counts, capture, heard, wake: () => onWake?.() };
}

describe("wakes by her name", () => {
  it("counts each wake, and a wake whose line heard no words as false", async () => {
    const d = desk();
    await settle();
    expect(d.capture).toHaveBeenCalledOnce();
    d.wake();
    const open = vi.fn(async () => "none" as const);
    // The turn her name started opens its ear through the capture her name woke.
    expect(await d.mount.first(open)(new AbortController().signal)).not.toBe("none");
    d.heard("");
    // A turn the person started by a click is never a false wake.
    expect(await d.mount.first(open)(new AbortController().signal)).toBe("none");
    d.heard("");
    expect(await d.counts()).toEqual({ "wake.heard": 1, "wake.false": 1 });
    d.mount.stop();
  });

  it("a wake that heard words is not false", async () => {
    const d = desk();
    await settle();
    d.wake();
    await d.mount.first(async () => "none" as const)(new AbortController().signal);
    d.heard("메일 확인해줘");
    expect(await d.counts()).toEqual({ "wake.heard": 1 });
    d.mount.stop();
  });
});
