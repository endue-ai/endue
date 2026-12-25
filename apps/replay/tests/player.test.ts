// Acceptance tests of #1734 (ADR 0831): the replay plays an errand's frames on its time line at
// 1×, 2× and 4×, jumps to a step, outlines the step's mark, covers the masks while hiding is on,
// says the replay's length against the work's, and "Save a video to share" asks the core for one.
import { describe, expect, it } from "vitest";
import { HOLD, lengthOf, slotAt, stepStart, timeline } from "../ui/player.js";
import { createReplay, type Model, TICK_MS } from "../ui/replay.js";

const frame = (n: number, step: number, when: "before" | "after") => ({
  n,
  at: "2026-12-18T08:40:12.000Z",
  step,
  when,
  width: 800,
  height: 400,
  ...(when === "after" ? { mark: { x: 400, y: 100, width: 80, height: 40 } } : {}),
  masks: [{ x: 0, y: 200, width: 200, height: 20 }],
});

const GOT = {
  replay: {
    id: "turn-41",
    agent: "eris",
    started: "2026-12-18T08:40:12.000Z",
    ended: "2026-12-18T08:41:05.000Z",
    seconds: 53,
    steps: 2,
    frames: 4,
    apps: ["Mail"],
  },
  steps: [
    {
      n: 1,
      at: "2026-12-18T08:40:12.000Z",
      app: "Mail",
      action: "search the inbox",
      ok: true,
      frames: [0, 1],
    },
    {
      n: 2,
      at: "2026-12-18T08:41:00.000Z",
      app: "Mail",
      action: "press Send",
      ok: false,
      error: "no window",
      frames: [2, 3],
    },
  ],
  frames: [
    frame(0, 1, "before"),
    frame(1, 1, "after"),
    frame(2, 2, "before"),
    frame(3, 2, "after"),
  ],
};

function setup(answers: Record<string, () => unknown> = {}) {
  let now = 0;
  const timers = new Set<() => void>();
  const clock = {
    now: () => now,
    every: (_ms: number, run: () => void) => {
      timers.add(run);
      return () => timers.delete(run);
    },
  };
  const advance = (ms: number) => {
    for (let t = 0; t < ms; t += TICK_MS) {
      now += TICK_MS;
      for (const run of [...timers]) run();
    }
  };
  type Params = Record<string, unknown>;
  const calls: Array<{ method: string; params: Params }> = [];
  const bridge = {
    call: async (method: string, params: Params) => {
      calls.push({ method, params });
      if (answers[method]) return answers[method]();
      if (method === "computer.replays.list") return { replays: [GOT.replay] };
      if (method === "computer.replays.get") return GOT;
      if (method === "computer.replays.frame")
        return { image: `F${params.frame}`, mediaType: "image/png", width: 800, height: 400 };
      if (method === "computer.replays.export")
        return { path: "/Users/me/Movies/eris-replay-20261218-084105.mp4", seconds: 4 };
      throw new Error(method);
    },
  };
  const shown: Model[] = [];
  const t = (id: string, params: Record<string, string | number> = {}) =>
    `${id}${Object.keys(params).length ? ` ${JSON.stringify(params)}` : ""}`;
  const replay = createReplay(bridge, { show: (m) => shown.push(m) }, t, clock);
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  return { replay, calls, advance, flush, last: () => shown.at(-1) as Model };
}

describe("the time line", () => {
  it("holds a frame before a step and a longer one after it", () => {
    const line = timeline(GOT.frames as never);
    expect(lengthOf(line)).toBe(2 * (HOLD.before + HOLD.after));
    expect(slotAt(line, 0)?.frame.n).toBe(0);
    expect(slotAt(line, HOLD.before)?.frame.n).toBe(1);
    expect(stepStart(line, 2)).toBe(HOLD.before + HOLD.after);
  });
});

describe("a replay", () => {
  it("opens the newest, shows its steps, the time and the first picture", async () => {
    const { replay, calls, flush, last } = setup();
    await replay.open(undefined);
    await flush();
    expect(calls.map((c) => c.method).slice(0, 2)).toEqual([
      "computer.replays.list",
      "computer.replays.get",
    ]);
    const model = last();
    expect(model.state).toBe("ready");
    expect(model.title).toBe("search the inbox");
    expect(model.steps.map((s) => s.current)).toEqual([true, false]);
    expect(model.steps[1]?.failed).toBe("step.failed. no window");
    expect(model.picture).toBe("data:image/png;base64,F0");
    expect(model.time).toContain('"length":"4.0"');
    expect(model.time).toContain('"took":"53.0"');
    expect(model.ticks).toEqual([
      { step: 1, at: 0 },
      { step: 2, at: 0.5 },
    ]);
  });

  it("plays faster at 2× and 4×, and jumps to a step", async () => {
    const { replay, advance, flush, last } = setup();
    await replay.open("turn-41");
    replay.speed(4);
    replay.play();
    advance(500);
    await flush();
    // 0.5 s at 4× is 2 s: the second step's frame before it.
    expect(last().steps.map((s) => s.current)).toEqual([false, true]);
    replay.pause();
    replay.speed(1);
    replay.step(1);
    expect(last().steps.map((s) => s.current)).toEqual([true, false]);
    replay.play();
    advance(4000);
    expect(last().playing).toBe(false);
    expect(last().played).toBe(1);
  });

  it("outlines the step's mark and covers the masks while hiding is on", async () => {
    const { replay, flush, last } = setup();
    await replay.open("turn-41");
    replay.step(1);
    replay.speed(1);
    replay.play();
    replay.pause();
    replay.step(2);
    await flush();
    expect(last().masks).toEqual([{ x: 0, y: 50, width: 25, height: 5 }]);
    replay.mask(false);
    expect(last().masks).toEqual([]);
    // The frame after a step has its mark.
    const { replay: r2, advance, last: last2 } = setup();
    await r2.open("turn-41");
    r2.play();
    advance(HOLD.before + 100);
    expect(last2().mark).toEqual({ x: 50, y: 25, width: 10, height: 10 });
  });

  it("saves a video to share, hidden as the page shows it", async () => {
    const { replay, calls, last } = setup();
    await replay.open("turn-41");
    await replay.save();
    expect(calls.at(-1)).toEqual({
      method: "computer.replays.export",
      params: { id: "turn-41", mask: true, scope: { permission: "computer:see" } },
    });
    expect(last().status).toContain("eris-replay-20261218-084105.mp4");
  });

  it("says when there is none, or it is gone", async () => {
    const { replay, last } = setup();
    await replay.open("missing");
    expect(last().state).toBe("ready");
    const empty = createReplay(
      { call: async () => ({ replays: [] }) },
      { show: () => {} },
      (id) => id,
      { now: () => 0, every: () => () => {} },
    );
    await empty.open(undefined);
    expect(empty.model().state).toBe("empty");
    let code = "not_found";
    const gone = createReplay(
      { call: async () => Promise.reject(Object.assign(new Error(code), { code })) },
      { show: () => {} },
      (id) => id,
      { now: () => 0, every: () => () => {} },
    );
    await gone.open("turn-1");
    expect(gone.model()).toMatchObject({ state: "gone", failure: null });
    code = "io_error";
    await gone.open("turn-1");
    const { state, failure } = gone.model();
    expect(state).toBe("failed");
    expect(failure).toMatchObject({ title: "openFailed", error: { code } });
    code = "not_found";
    failure?.retry?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(gone.model().state).toBe("gone");
  });

  it("says why a video was not saved", async () => {
    const { replay, last } = setup({
      "computer.replays.export": () => {
        throw Object.assign(new Error("no space left on device"), { code: "io_error" });
      },
    });
    await replay.open("turn-41");
    await replay.save();
    expect(last().status).toMatchObject({ title: "saveFailed", error: { code: "io_error" } });
    expect(last().saving).toBe(false);
  });
});
