// @vitest-environment jsdom
// Her teaching marks that stay (ADR 0787): the desk counts them from the core's events, clears them
// on "표시 지워" (and a bare "지워" while some stay) without a brain, and on its own an hour after
// the last one; the stop and a clear from elsewhere take the count to nothing.
import type { BridgeEvent } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { ManualClock } from "../clock";
import { routeOf } from "../propose/route";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import {
  KEEP_MS,
  KEPT,
  Kept,
  keptFor,
  marksFirst,
  mountMarks,
  UNMARK,
  unmarkIntent,
} from "./marks";

const frame = { x: 10, y: 10, width: 40, height: 20 };
const point = (step?: number, stay = true): BridgeEvent =>
  ({
    event: "computer.point",
    data: {
      frame,
      seconds: stay ? 0 : 4,
      ...(stay ? { stay: true } : {}),
      ...(step ? { step } : {}),
    },
  }) as BridgeEvent;
const CLEAR = { event: "computer.point.clear", data: {} } as BridgeEvent;
const STOPPED = {
  event: "computer.activity",
  data: { state: "stopped", caller: "desk" },
} as unknown as BridgeEvent;

function desk(fails = false) {
  const store = new Store(emptyState("en"));
  const clock = new ManualClock();
  const said: string[] = [];
  const spoken: string[] = [];
  const defined = new Map<string, { run: (args?: unknown) => unknown }>();
  const listeners = new Set<(event: BridgeEvent) => void>();
  const ctx = {
    store,
    ticker: clock,
    eris: { say: (text: string) => said.push(text) },
    bridge: {},
    runtime: {
      notify: () => {},
      settings: { get: () => undefined },
      commands: {
        define: (id: string, spec: { run: (args?: unknown) => unknown }) => {
          defined.set(id, spec);
          return () => defined.delete(id);
        },
        has: (id: string) => defined.has(id),
        run: (id: string, args?: unknown) => defined.get(id)?.run(args),
      },
    },
  } as unknown as ShellCtx;
  const tell = (event: BridgeEvent) => {
    for (const listener of [...listeners]) listener(event);
  };
  const call = vi.fn(async (method: string) => {
    if (fails) throw new Error("no");
    if (method === "computer.point.clear") setTimeout(() => tell(CLEAR), 0);
    return {};
  });
  const core = {
    call,
    onEvent: (listener: (event: BridgeEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const off = mountMarks(ctx, core as never, {
    speak: (line) => {
      spoken.push(line);
      return null;
    },
  });
  const run = (args?: unknown) => defined.get(UNMARK)?.run(args);
  return { ctx, store, clock, said, spoken, call, tell, off, run, kept: keptFor(store) };
}

describe("the marks that stay", () => {
  it("counts each mark that stays, one per step, nine at most", () => {
    const kept = new Kept();
    const seen = vi.fn();
    kept.watch(seen);
    expect(kept.heard(point(1))).toBe(true);
    expect(kept.heard(point(2))).toBe(true);
    expect(kept.heard(point(1))).toBe(true);
    expect(kept.count()).toBe(2);
    expect(kept.heard(point(undefined, false))).toBe(false);
    expect(kept.count(), "a passing ring is not kept").toBe(2);
    for (let i = 0; i < 12; i++) kept.heard(point());
    expect(kept.count()).toBe(KEPT);
    expect(kept.heard(CLEAR)).toBe(true);
    expect(kept.count()).toBe(0);
    expect(kept.heard(CLEAR), "nothing more to clear").toBe(false);
    kept.heard(point(3));
    expect(kept.heard(STOPPED), "the stop takes them away").toBe(true);
    expect(kept.count()).toBe(0);
    expect(seen).toHaveBeenCalled();
  });

  it("hears a clear in every language, and a bare one only while some stay", () => {
    for (const line of [
      "표시 지워",
      "표시 다 지워줘.",
      "Clear the marks",
      "印を消して",
      "清除标记",
    ])
      expect(unmarkIntent(line, false), line).toBe(true);
    for (const line of ["efface les marques", "Markierungen löschen"])
      expect(unmarkIntent(line, false), line).toBe(true);
    for (const line of ["지워", "지워줘!", "clear", "消して", "清除", "efface", "lösch das"]) {
      expect(unmarkIntent(line, true), line).toBe(true);
      expect(unmarkIntent(line, false), `${line} with nothing on the screen`).toBe(false);
    }
    for (const line of ["이 파일 지워", "clear the trash", "메일 보내"])
      expect(unmarkIntent(line, true), line).toBe(false);
  });

  it("clears them when asked, and says so", async () => {
    const d = desk();
    d.tell(point(1));
    d.tell(point(2));
    const done = await d.run();
    expect(d.call).toHaveBeenCalledWith("computer.point.clear", {
      scope: { permission: "computer:see" },
    });
    expect(done).toEqual({ said: "Cleared the marks." });
    expect(d.said).toEqual(["Cleared the marks."]);
    await new Promise((r) => setTimeout(r, 0));
    expect(d.kept.count()).toBe(0);
  });

  it("says there are none without asking the core, and why a clear failed", async () => {
    const d = desk();
    expect(await d.run({ quiet: true })).toEqual({ said: "There are no marks on the screen." });
    expect(d.call).not.toHaveBeenCalled();
    expect(d.said, "quiet: her voice turn says it").toEqual([]);
    const failing = desk(true);
    failing.tell(point(1));
    expect(await failing.run()).toEqual({
      said: "I couldn’t clear the marks. Stop clears them too.",
    });
  });

  it("clears them on its own an hour after the last one", () => {
    const d = desk();
    d.tell(point(1));
    d.clock.advance(KEEP_MS - 1000);
    d.tell(point(2));
    d.clock.advance(KEEP_MS - 1000);
    expect(d.call, "a new mark starts the hour again").not.toHaveBeenCalled();
    d.clock.advance(1000);
    expect(d.call).toHaveBeenCalledWith("computer.point.clear", {
      scope: { permission: "computer:see" },
    });
    d.off();
  });

  it("answers a spoken clear before the brain, and a bare one only while marks stay", async () => {
    const d = desk();
    const brain = vi.fn(async (text: string) => ({ text: `brain: ${text}` }));
    const answer = marksFirst(d.ctx, brain);
    expect(await answer("지워")).toEqual({ text: "brain: 지워" });
    d.tell(point(1));
    expect(await answer("지워")).toEqual({ text: "Cleared the marks." });
    await new Promise((r) => setTimeout(r, 0));
    expect(await answer("표시 지워")).toEqual({ text: "There are no marks on the screen." });
    expect(await answer("메일 확인해줘")).toEqual({ text: "brain: 메일 확인해줘" });
    expect(brain).toHaveBeenCalledTimes(2);
  });

  it("routes a typed clear to the desk's command", () => {
    expect(routeOf("표시 지워")).toEqual({ to: "unmark" });
    expect(routeOf("지워")).toEqual({ to: "talk" });
    expect(routeOf("지워", true, true)).toEqual({ to: "unmark" });
  });
});
