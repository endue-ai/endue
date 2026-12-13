// @vitest-environment jsdom
// The desk's input feeds the pace, and its nudges reach the feed (ADR 0627, #1286).
import { afterEach, describe, expect, it } from "vitest";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { watchPace } from "./pace-source";
import type { FeedItem } from "./types";

const MINUTE = 60_000;
const at = (hour: number, minute = 0, day = 14) => new Date(2026, 11, day, hour, minute).getTime();

const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
});

function desk(on: boolean, now = at(9)) {
  const store = new Store(emptyState("ko"));
  let wall = now;
  const kept = new Map<string, unknown>();
  const taken: FeedItem[] = [];
  const looks: (() => void)[] = [];
  const ctx = {
    store,
    wall: () => wall,
    bridge: {
      storage: {
        get: async (key: string) => kept.get(key),
        set: async (key: string, value: unknown) => void kept.set(key, value),
      },
    },
  } as unknown as ShellCtx;
  const off = watchPace(
    ctx,
    {
      on: () => on,
      stretch: () => 90,
      night: () => 23 * 60,
      take: (item) => taken.push(item),
      every: (_ms, look) => {
        looks.push(look);
        return () => {};
      },
    },
    document,
  );
  offs.push(off);
  const settle = async () => {
    for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return {
    taken,
    settle,
    press: (kind: "keydown" | "pointerdown" = "keydown") => document.dispatchEvent(new Event(kind)),
    tick: () => {
      for (const look of looks) look();
    },
    to: (ms: number) => {
      wall = ms;
    },
  };
}

describe("the pace's source", () => {
  it("the desk's input feeds the pace, and its nudges reach the feed", async () => {
    const d = desk(true);
    await d.settle();
    for (let i = 0; i <= 90; i++) {
      d.to(at(9) + i * MINUTE);
      d.press(i % 2 ? "keydown" : "pointerdown");
    }
    d.tick();
    expect(d.taken).toHaveLength(1);
    expect(d.taken[0]?.source).toBe("pace");
    expect(d.taken[0]?.importance).toBe("high");
    expect(d.taken[0]?.line).toContain("1시간 30분");
    d.to(at(23, 5));
    d.press();
    d.tick();
    expect(d.taken).toHaveLength(2);
    expect(d.taken[1]?.key.startsWith("pace:night")).toBe(true);
  });

  it("off by default: nothing is watched", async () => {
    const d = desk(false);
    await d.settle();
    for (let i = 0; i <= 120; i++) {
      d.to(at(9) + i * MINUTE);
      d.press();
    }
    d.tick();
    expect(d.taken).toEqual([]);
  });
});
