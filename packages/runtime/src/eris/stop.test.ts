// "Stop Eris" and the Listening switch (ER-04, ER-05): Stop reaches a turn wherever it is, says
// when nothing runs, and turning Listening on says once what hands-free use does.
import { describe, expect, it, vi } from "vitest";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { defineStop, STOP, stopAll, watchListening } from "./stop";

function desk(handsFree = true) {
  const store = new Store(emptyState("en"));
  const notify = vi.fn();
  const defined = new Map<string, () => unknown>();
  const ctx = {
    store,
    bridge: handsFree ? { handsFree: { hear: vi.fn() } } : {},
    ticker: { now: () => 0 },
    tr: (key: string) => `en:${key}`,
    runtime: {
      notify,
      commands: {
        define: (id: string, spec: { run: () => unknown }) => {
          defined.set(id, spec.run);
          return () => defined.delete(id);
        },
      },
    },
  } as unknown as ShellCtx;
  return { ctx, store, notify, defined };
}

describe("Stop Eris", () => {
  it("stops a typed turn in the core and a spoken one where it is", () => {
    const d = desk();
    const talk = { phase: "thinking" as const, cancel: vi.fn() };
    const turns = { stop: vi.fn(() => true) };
    expect(stopAll(d.ctx, talk, turns)).toBe(true);
    expect(turns.stop).toHaveBeenCalledOnce();
    expect(talk.cancel).toHaveBeenCalledOnce();
    // Nothing in flight: nothing to stop.
    expect(stopAll(d.ctx, { phase: "off", cancel: vi.fn() }, { stop: () => false })).toBe(false);
  });

  it("stopping her while Listening is on turns the switch off, so it says what is so", () => {
    const d = desk();
    d.store.set({ listening: true });
    const talk = { phase: "listening" as const, cancel: vi.fn() };
    expect(stopAll(d.ctx, talk, { stop: () => false })).toBe(true);
    expect(talk.cancel).toHaveBeenCalledOnce();
    expect(d.store.get().listening).toBe(false);
    // A typed turn stopped while she does not listen leaves the switch as it is.
    d.store.set({ listening: true });
    stopAll(d.ctx, { phase: "off", cancel: vi.fn() }, { stop: () => true });
    expect(d.store.get().listening).toBe(true);
  });

  it("ends kept listening, even between two of its lines (ADR 0711)", () => {
    const d = desk();
    d.store.set({ keepListening: true });
    const talk = { phase: "off" as const, cancel: vi.fn() };
    expect(stopAll(d.ctx, talk, { stop: () => false })).toBe(true);
    expect(talk.cancel).toHaveBeenCalledOnce();
    expect(d.store.get().keepListening).toBe(false);
  });

  it("says when she is not working on anything", () => {
    const d = desk();
    let running = false;
    defineStop(d.ctx, () => running);
    expect(d.defined.get(STOP)?.()).toEqual({ said: "Eris is not working on anything." });
    running = true;
    expect(d.defined.get(STOP)?.()).toBeUndefined();
  });
});

describe("the Listening switch", () => {
  it("starts hands-free use and says once what it does", () => {
    const d = desk();
    const talk = { phase: "off" as "off" | "asking", toggle: vi.fn(), cancel: vi.fn() };
    const off = watchListening(d.ctx, talk, () => {});
    d.store.set({ listening: true });
    expect(talk.toggle).toHaveBeenCalledOnce();
    expect(d.notify).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ title: "en:handsFreeOn", level: "info" }),
    );
    talk.phase = "asking";
    d.store.set({ listening: false });
    expect(talk.cancel).toHaveBeenCalledOnce();
    // On again: no second note this session.
    talk.phase = "off";
    d.store.set({ listening: true });
    expect(d.notify).toHaveBeenCalledOnce();
    off();
  });

  it("a desk that cannot act on the computer neither listens nor says so", () => {
    const d = desk(false);
    const talk = { phase: "off" as const, toggle: vi.fn(), cancel: vi.fn() };
    watchListening(d.ctx, talk, () => {});
    d.store.set({ listening: true });
    expect(talk.toggle).not.toHaveBeenCalled();
    expect(d.notify).not.toHaveBeenCalled();
  });
});
