/**
 * The line-end model's command and host (ADR 0880): Settings' steps go to the shell's private
 * command, only from the desk; while the model is not in use nothing is sent to the core; a core
 * that answers without it turns it off until Settings says it is back. The desk takes the model on
 * its own (ADR 0882): at start, and again after a line that ended before it was here.
 */
import { describe, expect, it, vi } from "vitest";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { inUse, type KeptModelStatus } from "./kept-model";
import { LINE_END_COMMAND, mountLineEndModel } from "./line-end-model";

const flush = () => new Promise((r) => setTimeout(r, 0));
const ready: KeptModelStatus = {
  version: "f766f81d3cfdf7737ac64aad813d91bbfd56bf93",
  local: true,
  phase: "ready",
  size: 32_411_198,
  received: 32_411_198,
  notice: "BSD 2-Clause License … MIT License",
};
const LINE = Int16Array.from([1, 2, 3]);

function desk(first: KeptModelStatus, check = vi.fn(async (_s: Int16Array) => 0.97)) {
  let status = first;
  /** The person's no: the shell's `keep` takes nothing while it holds. */
  let refused = false;
  const defined = new Map<string, { run: (args: unknown, from: { caller?: string }) => unknown }>();
  const model = {
    status: vi.fn(async () => status),
    choose: vi.fn(async (_v: string, local: boolean) => {
      refused = !local;
      status = { ...status, local };
      return status;
    }),
    keep: vi.fn(async () => {
      if (!refused && !inUse(status)) status = { ...status, local: true, phase: "downloading" };
      return status;
    }),
    retry: vi.fn(async () => status),
    remove: vi.fn(async () => {
      refused = true;
      status = { ...status, local: false, phase: "idle" as const, received: 0 };
      return status;
    }),
  };
  const ctx = {
    store: new Store(emptyState("ko")),
    bridge: { audio: { lineEnd: { check } }, lineEndModel: model },
    runtime: {
      commands: {
        define: (
          id: string,
          spec: { run: (args: unknown, from: { caller?: string }) => unknown },
        ) => {
          defined.set(id, spec);
          return () => defined.delete(id);
        },
      },
    },
  } as unknown as ShellCtx;
  const mounted = mountLineEndModel(ctx);
  const run = (action: string, caller = "desk") =>
    defined.get(LINE_END_COMMAND)?.run({ action }, { caller });
  const arrive = () => {
    status = { ...status, phase: "ready", received: status.size };
  };
  return { ...mounted, run, model, check, defined, arrive };
}

describe("desk.eris.lineEnd", () => {
  it("is in use only with a yes and the file whole", () => {
    expect(inUse(ready)).toBe(true);
    expect(inUse({ ...ready, local: false })).toBe(false);
    expect(inUse({ ...ready, phase: "downloading" })).toBe(false);
    expect(inUse(null)).toBe(false);
  });

  it("hears lines while it is in use, and nothing reaches the core once it is turned off", async () => {
    const d = desk(ready);
    await flush();
    await expect(d.host?.ended(LINE)).resolves.toBe(0.97);
    await expect(d.run("off")).resolves.toMatchObject({ local: false });
    expect(d.model.choose).toHaveBeenLastCalledWith(ready.version, false);
    await expect(d.host?.ended(LINE)).resolves.toBeUndefined();
    expect(d.check).toHaveBeenCalledTimes(1);
    await d.run("on");
    expect(d.model.choose).toHaveBeenLastCalledWith(ready.version, true);
    await expect(d.host?.ended(LINE)).resolves.toBe(0.97);
    await expect(d.run("remove")).resolves.toMatchObject({ phase: "idle" });
    await expect(d.host?.ended(LINE)).resolves.toBeUndefined();
    d.stop();
    expect(d.defined.has(LINE_END_COMMAND)).toBe(false);
  });

  it("takes the model at start, and hears with it from the first line after it is here", async () => {
    const d = desk({ ...ready, local: false, phase: "idle", received: 0 });
    await flush();
    expect(d.model.keep).toHaveBeenCalledOnce();
    expect(d.model.choose).not.toHaveBeenCalled();
    // Not here yet: the words decide, nothing reaches the core, and the desk asks again.
    await expect(d.host?.ended(LINE)).resolves.toBeUndefined();
    await flush();
    expect(d.model.keep).toHaveBeenCalledTimes(2);
    expect(d.check).not.toHaveBeenCalled();
    d.arrive();
    await expect(d.host?.ended(LINE)).resolves.toBeUndefined();
    await flush();
    await expect(d.host?.ended(LINE)).resolves.toBe(0.97);
    expect(d.check).toHaveBeenCalledOnce();
    expect(d.model.keep).toHaveBeenCalledTimes(3);
  });

  it("after the person's no it takes nothing, and Stop and Retry reach the shell", async () => {
    const d = desk({ ...ready, local: true, phase: "downloading", received: 1024 });
    await flush();
    await d.run("stop");
    expect(d.model.choose).toHaveBeenLastCalledWith(ready.version, false);
    d.arrive();
    for (let line = 0; line < 3; line++) {
      await expect(d.host?.ended(LINE)).resolves.toBeUndefined();
      await flush();
    }
    expect(d.check).not.toHaveBeenCalled();
    await expect(d.run("status")).resolves.toMatchObject({ local: false });
    await d.run("on");
    expect(d.model.choose).toHaveBeenLastCalledWith(ready.version, true);
    await d.run("retry");
    expect(d.model.retry).toHaveBeenCalledOnce();
    await expect(d.run("download")).resolves.toMatchObject({ local: true });
    expect(d.model.choose).toHaveBeenCalledTimes(3);
  });

  it("a core without the model turns it off until Settings looks again", async () => {
    const check = vi.fn(async (_s: Int16Array): Promise<number> => {
      throw new Error("unsupported");
    });
    const d = desk(ready, check);
    await flush();
    await expect(d.host?.ended(LINE)).resolves.toBeUndefined();
    await expect(d.host?.ended(LINE)).resolves.toBeUndefined();
    await flush();
    await expect(d.host?.ended(LINE)).resolves.toBeUndefined();
    expect(check).toHaveBeenCalledTimes(1);
    // The model is here: the desk does not take it again on the core's word.
    expect(d.model.keep).toHaveBeenCalledOnce();
    check.mockResolvedValue(0.5);
    await d.run("status");
    await expect(d.host?.ended(LINE)).resolves.toBe(0.5);
  });

  it("only the desk runs it, and a desk without the model's download or check has none", async () => {
    const d = desk(ready);
    expect(() => d.run("remove", "com.example.app")).toThrow("the desk alone runs this");
    expect(d.model.remove).not.toHaveBeenCalled();
    const bare = mountLineEndModel({
      store: new Store(emptyState("ko")),
      bridge: { audio: {} },
      runtime: { commands: { define: vi.fn() } },
    } as unknown as ShellCtx);
    expect(bare.host).toBeUndefined();
    bare.stop();
  });
});
