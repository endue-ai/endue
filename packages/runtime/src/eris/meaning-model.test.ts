/**
 * The model that finds memories by their meaning, on the desk (ADR 0994): taken on its own only once
 * there is enough to find, looked at again after each thing she keeps, never after the person's no,
 * and driven from Settings through a command the desk alone runs.
 */
import type { BridgeEvent } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import type { KeptModelStatus } from "./kept-model";
import { FACTS, MEANING_COMMAND, mountMeaningModel, TURNS } from "./meaning-model";

const flush = () => new Promise((r) => setTimeout(r, 0));
const fresh: KeptModelStatus = {
  version: "e66a79ccc629ecce20a9c54c55bf3d5a8d7a4b13",
  local: false,
  undecided: true,
  phase: "idle",
  size: 137_000_384,
  received: 0,
};
const ready: KeptModelStatus = {
  ...fresh,
  local: true,
  undecided: undefined,
  phase: "ready",
  received: fresh.size,
};

type Run = (args: unknown, from: { caller?: string }) => unknown;

/** What she remembers: facts and turns, and the turns the desk did with no model, the newest. */
type Kept = { fact: number; episode: number; acts?: number };

/** A desk that remembers what is `kept`, over a shell whose model stands at `first`. */
function desk(kept: Kept, first = fresh, started?: Promise<void>) {
  let status = first;
  const defined = new Map<string, Run>();
  const model = {
    status: vi.fn(async () => status),
    choose: vi.fn(async (_v: string, local: boolean) => {
      status = { ...status, local, undecided: undefined };
      return status;
    }),
    keep: vi.fn(async () => {
      if (status.undecided)
        status = { ...status, local: true, undecided: undefined, phase: "downloading" };
      return status;
    }),
    retry: vi.fn(async () => status),
    remove: vi.fn(async () => {
      status = { ...status, local: false, phase: "idle" as const, received: 0 };
      return status;
    }),
  };
  const call = vi.fn(
    async (_method: string, params: { kind: "fact" | "episode"; limit: number }) => {
      if (kept[params.kind] < 0) throw new Error("no memory");
      const some = (length: number, by: string) => Array.from({ length }, () => ({ by }));
      const acts = params.kind === "episode" ? some(kept.acts ?? 0, "desk") : [];
      const entries = [...acts, ...some(kept[params.kind], "eris")];
      return { entries: entries.slice(0, params.limit) };
    },
  );
  const listeners = new Set<(event: BridgeEvent) => void>();
  const core = {
    call,
    onEvent: (listener: (event: BridgeEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const ctx = {
    store: new Store(emptyState("ko")),
    bridge: { meaningModel: model },
    runtime: {
      commands: {
        define: (id: string, spec: { run: Run }) => {
          defined.set(id, spec.run);
          return () => defined.delete(id);
        },
      },
    },
    started,
  } as unknown as ShellCtx;
  const stop = mountMeaningModel(ctx, core as never);
  const keeps = async (event = "memory.changed") => {
    for (const listener of listeners) listener({ event } as BridgeEvent);
    await flush();
  };
  const run = (action: string, caller = "desk") =>
    defined.get(MEANING_COMMAND)?.({ action }, { caller });
  const arrive = () => {
    status = { ...status, phase: "ready", received: status.size };
  };
  return { stop, keeps, run, model, call, defined, listeners, arrive };
}

describe("desk.eris.meaning", () => {
  it("takes the model at start when she remembers more facts than a turn carries, or many turns", async () => {
    for (const kept of [
      { fact: FACTS + 1, episode: 0 },
      { fact: 0, episode: TURNS + 1 },
    ]) {
      const d = desk(kept);
      await flush();
      expect(d.model.keep, JSON.stringify(kept)).toHaveBeenCalledOnce();
    }
  });

  it("counts no turn the desk did by itself, however many they are", async () => {
    const kept = { fact: 0, episode: TURNS, acts: 300 };
    const d = desk(kept);
    await flush();
    expect(d.model.keep).not.toHaveBeenCalled();
    kept.episode += 1;
    await d.keeps();
    expect(d.model.keep).toHaveBeenCalledOnce();
  });

  it("with little to find it downloads nothing, and looks again after each thing she keeps", async () => {
    const kept = { fact: FACTS, episode: TURNS };
    const d = desk(kept);
    await flush();
    await d.keeps();
    await d.keeps("app.changed");
    expect(d.call).toHaveBeenCalledTimes(4);
    expect(d.model.keep).not.toHaveBeenCalled();
    await expect(d.run("status")).resolves.toMatchObject({ undecided: true });
    kept.fact += 1;
    await d.keeps();
    expect(d.model.keep).toHaveBeenCalledOnce();
    // Not here yet: each next thing she keeps asks the shell again, which waits after a failure.
    await d.keeps();
    expect(d.model.keep).toHaveBeenCalledTimes(2);
    d.arrive();
    await d.keeps();
    expect(d.model.keep).toHaveBeenCalledTimes(3);
    // Here: nothing more is asked, of memory or of the shell.
    const asked = d.call.mock.calls.length;
    await d.keeps();
    await d.keeps();
    expect(d.model.keep).toHaveBeenCalledTimes(3);
    expect(d.call).toHaveBeenCalledTimes(asked);
  });

  it("the person's no ends the asking until Settings turns it on", async () => {
    const d = desk({ fact: 100, episode: 100 }, ready);
    await flush();
    for (const no of ["off", "remove", "stop"]) {
      await d.run(no);
      const before = d.model.keep.mock.calls.length;
      await d.keeps();
      await d.keeps();
      expect(d.model.keep, no).toHaveBeenCalledTimes(before);
    }
    await d.run("on");
    expect(d.model.choose).toHaveBeenLastCalledWith(ready.version, true);
    await d.keeps();
    expect(d.model.keep).toHaveBeenCalledTimes(2);
  });

  it("waits for the desk's start, and a desk whose memory does not answer asks again later", async () => {
    let begin = () => {};
    const started = new Promise<void>((done) => {
      begin = done;
    });
    const kept = { fact: -1, episode: 0 };
    const d = desk(kept, fresh, started);
    await flush();
    expect(d.call).not.toHaveBeenCalled();
    begin();
    await flush();
    expect(d.call).toHaveBeenCalledOnce();
    kept.fact = 20;
    await d.keeps();
    expect(d.model.keep).toHaveBeenCalledOnce();
    d.stop();
    expect([d.listeners.size, d.defined.size]).toEqual([0, 0]);
  });

  it("only the desk runs it, and a desk without the download has none", () => {
    const d = desk({ fact: 0, episode: 0 });
    expect(() => d.run("remove", "com.example.app")).toThrow("the desk alone runs this");
    expect(d.model.remove).not.toHaveBeenCalled();
    const define = vi.fn();
    const bare = {
      store: new Store(emptyState("ko")),
      bridge: {},
      runtime: { commands: { define } },
    } as unknown as ShellCtx;
    mountMeaningModel(bare, { call: vi.fn(), onEvent: vi.fn() } as never)();
    expect(define).not.toHaveBeenCalled();
  });
});
