// @vitest-environment jsdom
// The whole window on the preview's seeded engine: the studio mounted with a bridge whose
// proc.spawn runs dev/fake's docker, so the dashboard, the containers, an action, a container's
// logs and the agents' commands are checked end to end, streams and all.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { docker } from "../dev/fake/cli.mjs";
import { createWorld, seedEvents } from "../dev/fake/world.mjs";
import { PAGES } from "../ui/pages.js";
import { createStudio } from "../ui/studio.js";

type Listener = (event: { event: string; data: Record<string, unknown> }) => void;
type Input = (data: string, close: boolean) => void;
type Io = { stop(): void; input: Input[] };

function fakeBridge(saved?: unknown) {
  const world = createWorld();
  seedEvents(world);
  const listeners = new Set<Listener>();
  const emit: Listener = (e) => {
    for (const l of listeners) l(e);
  };
  const procs = new Map<string, Io>();
  let next = 0;
  let closed = false;
  let state = saved;
  let unload = async () => {};
  const spawned: Array<{ procId: string; args: string[] }> = [];
  const killed: string[] = [];
  const handlers = new Map<string, (args: unknown) => unknown>();
  const bridge = {
    onEvent: (l: Listener) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    call: async (method: string, params: Record<string, unknown>) => {
      if (method === "proc.spawn") {
        if (closed) throw new Error("The test bridge is closed");
        const procId = `p${++next}`;
        const kill: Array<() => void> = [];
        const input: Input[] = [];
        let ended = false;
        const exit = (code: number) => {
          if (ended) return;
          ended = true;
          procs.delete(procId);
          emit({ event: "proc.exit", data: { procId, code, signal: null } });
        };
        const out = (stream: string) => (text: string) => {
          if (!ended)
            emit({ event: "proc.output", data: { procId, stream, data: text, encoding: "utf8" } });
        };
        const start = setTimeout(() =>
          docker(world, params.args as string[], {
            out: out("stdout"),
            err: out("stderr"),
            exit,
            onKill: (fn: () => void) => kill.push(fn),
            onInput: (fn: Input) => input.push(fn),
          }),
        );
        spawned.push({ procId, args: params.args as string[] });
        procs.set(procId, {
          input,
          stop() {
            clearTimeout(start);
            for (const fn of kill) fn();
            exit(143);
          },
        });
        return { procId };
      }
      if (method === "proc.kill") {
        killed.push(String(params.procId));
        procs.get(String(params.procId))?.stop();
        return {};
      }
      if (method === "proc.write") {
        for (const fn of procs.get(String(params.procId))?.input ?? [])
          fn(String(params.data), params.close === true);
        return {};
      }
      throw Object.assign(new Error(`${method} is not here`), { code: "unsupported" });
    },
  };
  const ctx = {
    bridge,
    commands: {
      on: (id: string, fn: (a: unknown) => unknown) => handlers.set(id, fn),
      run: async () => ({}),
    },
    state: {
      get: () => state,
      set: (value: unknown) => {
        state = value;
      },
    },
    surface: {
      onUnload: (fn: () => Promise<void>) => {
        unload = fn;
      },
    },
    settings: { get: async () => undefined, set: async () => {}, onChange: () => () => {} },
  };
  return {
    ctx,
    handlers,
    world,
    killed,
    /** The streams saved for the next page. */
    kept: () => (state as { streams: string[] }).streams,
    /** The processes that run docker's `sub`, oldest first. */
    of: (sub: string) => spawned.filter((s) => s.args[0] === sub),
    unload: () => unload(),
    emit,
    dispose() {
      closed = true;
      listeners.clear();
      for (const proc of procs.values()) proc.stop();
    },
  };
}

const until = async (test: () => boolean, ms = 4000) => {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
};

let stop = () => {};

beforeEach(() => {
  document.body.replaceChildren();
  globalThis.requestAnimationFrame ??= (cb: FrameRequestCallback) =>
    setTimeout(() => cb(0), 0) as unknown as number;
});
afterEach(() => {
  stop();
  stop = () => {};
});

it("stops queued and running fixture streams without late output", async () => {
  vi.useFakeTimers();
  try {
    const { ctx, dispose } = fakeBridge();
    const { bridge } = ctx;
    let output = 0;
    bridge.onEvent((event) => {
      if (event.event === "proc.output") output++;
    });
    const pending = await bridge.call("proc.spawn", { args: ["stats"] });
    await bridge.call("proc.kill", pending);
    await vi.advanceTimersByTimeAsync(0);
    expect(output).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    await bridge.call("proc.spawn", { args: ["stats"] });
    await vi.advanceTimersByTimeAsync(0);
    expect(output).toBeGreaterThan(0);
    dispose();
    const stopped = output;
    await vi.advanceTimersByTimeAsync(3000);
    expect(output).toBe(stopped);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.clearAllTimers();
    vi.useRealTimers();
  }
});

describe("Docker Studio on the seeded engine", () => {
  it("draws the dashboard, the containers by stack, an action and a container's logs", async () => {
    const { ctx, handlers, dispose } = fakeBridge();
    const app = createStudio(ctx, document, PAGES);
    stop = () => {
      dispose();
      app.live.stop();
    };
    const { wireCommands } = await import("../ui/commands.js");
    wireCommands(ctx, app);
    await app.start();
    await until(
      () => app.store.state.containers.length === 14 && app.store.state.images.length > 0,
    );

    await until(() => document.querySelector(".tile .tile-value")?.textContent === "10");
    expect(document.querySelectorAll(".tile")).toHaveLength(4);
    expect(document.querySelector(".tile")?.textContent).toContain("Running containers");
    expect(document.querySelector(".attention")?.textContent).toContain("shop-migrate-1");

    app.go("containers");
    await until(() => document.querySelectorAll(".row-item").length === 14);
    expect([...document.querySelectorAll(".group-name")].map((b) => b.textContent)).toEqual([
      "blog",
      "observability",
      "shop",
    ]);

    await handlers.get("endue.docker-studio.act")?.({ action: "stop", containers: ["shop-web-1"] });
    await until(
      () => app.store.state.containers.find((c) => c.name === "shop-web-1")?.state === "exited",
    );

    const api = app.store.state.containers.find((c) => c.name === "shop-api-1");
    app.open({ kind: "container", id: api?.id ?? "", tab: "logs" });
    await until(() => document.querySelectorAll(".log-line").length > 50);
    expect(document.querySelector(".level-chip.lv-error .tab-count")?.textContent).not.toBe("0");

    const state = (await handlers.get("endue.docker-studio.state")?.({})) as {
      containers: { running: number };
      problems: unknown[];
    };
    expect(state.containers.running).toBe(9);
    expect(state.problems.length).toBeGreaterThan(0);
  }, 20_000);
});

describe("a page nobody sees", () => {
  const see = (visibilityState: "visible" | "hidden") => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: visibilityState,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  };
  const open = async (saved?: unknown) => {
    const fake = fakeBridge(saved);
    const app = createStudio(fake.ctx, document, PAGES);
    stop = () => {
      fake.dispose();
      app.live.stop();
      see("visible");
    };
    await app.start();
    await until(() => fake.of("stats").length === 1 && fake.kept().length === 2);
    return { ...fake, app };
  };
  const ids = (list: Array<{ procId: string }>) => list.map((p) => p.procId);

  it("streams nothing of its own, and goes on from the last event when it shows", async () => {
    const { app, of, kept, killed, unload } = await open();
    expect(kept()).toEqual(ids([...of("events"), ...of("stats")]));
    const api = app.store.state.containers.find((c) => c.name === "shop-api-1");
    app.open({ kind: "container", id: api?.id ?? "", tab: "logs" });
    await until(() => document.querySelectorAll(".log-line").length > 50 && kept().length === 3);
    const streams = kept();
    const shown = document.querySelectorAll(".log-line").length;

    see("hidden");
    await until(() => kept().length === 0);
    expect(new Set(killed)).toEqual(new Set(streams));
    await unload();

    const activity = app.store.state.activity.length;
    see("visible");
    await until(() => kept().length === 3);
    const since = ({ args }: { args: string[] } = { args: [] }) =>
      args[args.indexOf("--since") + 1] ?? "";
    expect(Number(since(of("events")[1]))).toBeGreaterThan(Number(since(of("events")[0])));
    expect(since(of("logs")[1])).toMatch(/^\d{4}-\d\d-\d\dT/);
    await until(() => app.store.state.busy === 0);
    expect(app.store.state.activity.length).toBe(activity);
    expect(document.querySelectorAll(".log-line").length).toBeGreaterThanOrEqual(shown);
  }, 20_000);

  it("ends what the page before it left, and no shell the person opened", async () => {
    const { app, killed, kept, of } = await open({ page: "dashboard", streams: ["p-7", "p-8"] });
    expect(killed).toEqual(["p-7", "p-8"]);
    const api = app.store.state.containers.find((c) => c.name === "shop-api-1");
    app.open({ kind: "container", id: api?.id ?? "", tab: "exec" });
    await until(() => of("exec").length === 1);
    expect(kept()).not.toContain(of("exec")[0]?.procId);
    see("hidden");
    await until(() => kept().length === 0);
    expect(killed).not.toContain(of("exec")[0]?.procId);
  }, 20_000);

  it("counts the disk once for a run of events", async () => {
    const { of, emit } = await open();
    await until(() => of("system").length > 0);
    await new Promise((r) => setTimeout(r, 600));
    const before = of("system").length;
    for (let i = 0; i < 4; i++) {
      const line = JSON.stringify({
        Type: "container",
        Action: "start",
        Actor: { ID: "x" },
        time: Math.floor(Date.now() / 1000),
      });
      const procId = of("events")[0]?.procId;
      emit({
        event: "proc.output",
        data: { procId, stream: "stdout", data: `${line}\n`, encoding: "utf8" },
      });
      await new Promise((r) => setTimeout(r, 300));
    }
    expect(of("system").length - before).toBeLessThanOrEqual(1);
  }, 20_000);
});
