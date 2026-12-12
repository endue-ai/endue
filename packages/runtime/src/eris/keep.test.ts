// @vitest-environment jsdom
// Kept listening (ADR 0711): a long press on her or the command turns it on and opens her ear, says
// once how it ends, and shows on her figure; a press, the screen locking or her turn ends it; "stop"
// and "rest" are heard in the desk's six languages.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ShellCtx } from "../shell/context";
import { LONG_PRESS_MS } from "../shell/long-press";
import { emptyState, Store } from "../shell/state";
import { KEEP, mountKeep } from "./keep";
import type { TalkPhase } from "./talk";

function desk(phase: TalkPhase = "off") {
  const store = new Store(emptyState("ko"));
  const notify = vi.fn();
  const defined = new Map<string, () => unknown>();
  let lock: ((locked: boolean) => void) | undefined;
  const ctx = {
    store,
    bridge: {
      screen: {
        locked: (listener: (locked: boolean) => void) => {
          lock = listener;
          return () => {
            lock = undefined;
          };
        },
      },
    },
    ticker: { now: () => 0 },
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
  const talk = {
    phase,
    toggle: vi.fn(() => {
      talk.phase = "asking";
    }),
    cancel: vi.fn(() => {
      talk.phase = "off";
    }),
  };
  const el = document.createElement("div");
  document.body.append(el);
  const keep = mountKeep(ctx, el, () => talk, vi.fn());
  return { store, notify, defined, talk, el, keep, lock: (locked: boolean) => lock?.(locked) };
}

describe("kept listening", () => {
  afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  it("turned on, it opens her ear, shows on her figure and says once how it ends", () => {
    const d = desk();
    d.keep.toggle();
    expect(d.store.get().keepListening).toBe(true);
    expect(d.talk.toggle).toHaveBeenCalledOnce();
    expect(d.el.hasAttribute("data-kept")).toBe(true);
    expect(d.notify).toHaveBeenCalledOnce();
    expect(d.notify.mock.calls[0]?.[0].title).toContain("그만");
    d.keep.toggle();
    d.keep.toggle();
    // Once a session.
    expect(d.notify).toHaveBeenCalledOnce();
  });

  it("turned on while she answers, her ear opens after the answer, not over it", () => {
    const d = desk("speaking");
    d.keep.toggle();
    expect(d.talk.toggle).not.toHaveBeenCalled();
  });

  it("a press ends it and the listen in progress; with it off a press is a click", () => {
    const d = desk();
    expect(d.keep.press()).toBe(false);
    d.keep.toggle();
    d.talk.phase = "listening";
    expect(d.keep.press()).toBe(true);
    expect(d.store.get().keepListening).toBe(false);
    expect(d.talk.cancel).toHaveBeenCalledOnce();
    expect(d.el.hasAttribute("data-kept")).toBe(false);
  });

  it("turned off while she thinks, her answer still comes", () => {
    const d = desk();
    d.keep.toggle();
    d.talk.phase = "thinking";
    d.keep.toggle();
    expect(d.talk.cancel).not.toHaveBeenCalled();
  });

  it("ended by her own turn, nothing is cancelled twice", () => {
    const d = desk();
    d.keep.toggle();
    d.talk.phase = "asking";
    d.keep.end();
    expect(d.store.get().keepListening).toBe(false);
    expect(d.talk.cancel).not.toHaveBeenCalled();
  });

  it("the screen locking ends it", () => {
    const d = desk();
    d.keep.toggle();
    d.talk.phase = "listening";
    d.lock(true);
    expect(d.store.get().keepListening).toBe(false);
    expect(d.talk.cancel).toHaveBeenCalledOnce();
  });

  it("a long press on her turns it on, and another turns it off", () => {
    vi.useFakeTimers();
    const d = desk();
    const hold = () => {
      d.el.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, isPrimary: true, button: 0 }),
      );
      vi.advanceTimersByTime(LONG_PRESS_MS + 10);
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, isPrimary: true }));
      vi.advanceTimersByTime(1);
    };
    hold();
    expect(d.store.get().keepListening).toBe(true);
    hold();
    expect(d.store.get().keepListening).toBe(false);
  });

  it("the command turns it on and off, and goes when she does", () => {
    const d = desk();
    d.defined.get(KEEP)?.();
    expect(d.store.get().keepListening).toBe(true);
    d.defined.get(KEEP)?.();
    expect(d.store.get().keepListening).toBe(false);
    d.keep.stop();
    expect(d.defined.has(KEEP)).toBe(false);
  });

  it("hears “stop” and “rest” in the desk's six languages, and nothing else", () => {
    const { keep } = desk();
    for (const words of [
      "그만.",
      "멈춰",
      "에리스, 쉬어",
      "Stop!",
      "Go to sleep.",
      "やめて。",
      "エリス、休んで",
      "停下",
      "休息吧！",
      "Arrête-toi.",
      "Repose-toi",
      "Stopp",
      "Ruh dich aus",
    ])
      expect(keep.ends(words), words).toBe(true);
    for (const words of ["그만 좀 알려줘", "stop the music", "오늘 날씨 어때", ""])
      expect(keep.ends(words), words).toBe(false);
  });
});
