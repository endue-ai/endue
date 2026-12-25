// The rail's Listening button (Hey Eris) says it listens only once the person allows the microphone
// (#161, finding 11): while the question is open and after a no it stays off.
import { describe, expect, it } from "vitest";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { followHey, HEY_SETTING, toggleListening } from "./hey";
import { learnName } from "./wake-learn";

function desk() {
  const answers: Array<(granted: boolean) => void> = [];
  const ctx = {
    store: new Store(emptyState("en")),
    bridge: {
      perm: {
        request: (scope: string) =>
          new Promise<boolean>((resolve) => {
            expect(scope).toBe("mic");
            answers.push(resolve);
          }),
      },
    },
  } as unknown as ShellCtx;
  const settle = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  return { ctx, answers, settle, listening: () => ctx.store.get().listening };
}

describe("the rail's Listening button", () => {
  it("stays off while the microphone question is open, and turns on once it is allowed", async () => {
    const d = desk();
    void toggleListening(d.ctx);
    await d.settle();
    expect(d.listening()).toBe(false);
    // A second press while the question is up asks nothing more.
    void toggleListening(d.ctx);
    expect(d.answers).toHaveLength(1);
    d.answers[0]?.(true);
    await d.settle();
    expect(d.listening()).toBe(true);
  });

  it("stays off after a no, and turns off at once without asking", async () => {
    const d = desk();
    void toggleListening(d.ctx);
    d.answers[0]?.(false);
    await d.settle();
    expect(d.listening()).toBe(false);
    d.ctx.store.set({ listening: true });
    await toggleListening(d.ctx);
    expect(d.listening()).toBe(false);
    expect(d.answers).toHaveLength(1);
  });
});

// Hey Eris lasts across restarts (#1120): the switch is the `desk.eris.hey` setting, off by default,
// and a name never learned is learned from three sayings, each one line of hers asking for it.
describe("Hey Eris's setting", () => {
  function settings(initial?: boolean) {
    const values = new Map<string, unknown>();
    if (initial !== undefined) values.set(HEY_SETTING, initial);
    const listeners = new Set<(keys: string[]) => void>();
    return {
      values,
      get: <T>(key: string, fallback?: T) => (values.has(key) ? values.get(key) : fallback) as T,
      set: (key: string, value: unknown) => {
        values.set(key, value);
        for (const l of listeners) l([key]);
      },
      onChange: (l: (keys: string[]) => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    };
  }

  function withSettings(s: ReturnType<typeof settings>) {
    return {
      store: new Store(emptyState("en")),
      runtime: { settings: s },
      bridge: { perm: { request: async () => true } },
    } as unknown as ShellCtx;
  }

  it("starts off, and the switch writes the setting", async () => {
    const s = settings();
    const ctx = withSettings(s);
    const stop = followHey(ctx);
    expect(ctx.store.get().listening).toBe(false);
    await toggleListening(ctx);
    expect(s.values.get(HEY_SETTING)).toBe(true);
    await toggleListening(ctx);
    expect(s.values.get(HEY_SETTING)).toBe(false);
    stop();
  });

  it("is read again at start, and follows the settings window", () => {
    const s = settings(true);
    const ctx = withSettings(s);
    const stop = followHey(ctx);
    expect(ctx.store.get().listening).toBe(true);
    s.set(HEY_SETTING, false);
    expect(ctx.store.get().listening).toBe(false);
    stop();
  });

  it("asks for the wake-word scope where the desk listens for her name", async () => {
    const asked: string[] = [];
    const ctx = {
      store: new Store(emptyState("en")),
      bridge: {
        perm: {
          request: async (scope: string) => {
            asked.push(scope);
            return true;
          },
        },
        audio: { wake: { learn: async () => 1, forget: async () => {} } },
      },
    } as unknown as ShellCtx;
    await toggleListening(ctx);
    expect(asked).toEqual(["mic.wake"]);
  });

  it("learns her name from three sayings, asking for each", async () => {
    const asked: number[] = [];
    const learned: number[] = [];
    let opened = 0;
    const loud = Int16Array.from({ length: 320 }, (_, i) => (i % 2 ? 9000 : -9000));
    const quiet = new Int16Array(320);
    const ok = await learnName({
      ask: (n) => asked.push(n),
      wake: {
        learn: async (samples) => {
          learned.push(samples.length);
          return learned.length;
        },
        forget: async () => {},
      },
      capture: async (onFrame) => {
        opened += 1;
        // A second of silence, half a second of her name, then the quiet that ends it.
        const frame = (samples: Int16Array, rmsDb: number, atMs: number) =>
          onFrame({ samples, sampleRate: 16000, rmsDb, peakDb: rmsDb, atMs });
        queueMicrotask(() => {
          for (let i = 0; i < 50; i++) frame(quiet, -90, i * 20);
          for (let i = 50; i < 75; i++) frame(loud, -12, i * 20);
          for (let i = 75; i < 125; i++) frame(quiet, -90, i * 20);
        });
        return { captureId: `l${opened}`, stop: async () => {} };
      },
    });
    expect(ok).toBe(true);
    expect(asked).toEqual([1, 2, 3]);
    expect(opened).toBe(3);
    // Each saying is the name with a little of the quiet around it, never the second before it.
    for (const n of learned) expect(n).toBeLessThan(16000 * 1.5);
  });
});
