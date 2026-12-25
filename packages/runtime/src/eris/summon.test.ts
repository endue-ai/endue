import { describe, expect, it, vi } from "vitest";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { defineSummon, SUMMON } from "./summon";
import { waitingFor } from "./waiting";

describe("desk.eris.summon", () => {
  it("opens the talk line, and closes an open line only for a toggle", async () => {
    const store = new Store(emptyState("en"));
    const run = vi.fn(async (_id: string) => {});
    const off = vi.fn();
    const define = vi.fn((_id: string, _spec: { run(args: unknown): unknown }) => off);
    const ctx = { store, runtime: { commands: { define, run } } } as unknown as ShellCtx;
    const stop = defineSummon(ctx);
    const registration = define.mock.calls[0];
    if (!registration) throw new Error("desk.eris.summon was not registered");
    const [id, summon] = registration;
    expect(id).toBe(SUMMON);

    await summon.run({ toggle: true });
    expect(run.mock.calls).toEqual([["desk.shell.talk"]]);

    store.set({ composer: { open: true, text: "half", selected: 0 } });
    await summon.run({ toggle: true });
    expect(store.get().composer).toEqual({ open: false, text: "", selected: 0 });
    expect(run).toHaveBeenCalledTimes(1);

    store.set({ composer: { open: true, text: "", selected: 0 } });
    await summon.run({ toggle: false });
    expect(run.mock.calls).toEqual([["desk.shell.talk"], ["desk.shell.talk"]]);

    stop();
    expect(off).toHaveBeenCalledOnce();
  });

  it("summoning her lists what waits first, then opens the talk line", async () => {
    const store = new Store(emptyState("en"));
    const order: string[] = [];
    const run = vi.fn(async (id: string) => void order.push(id));
    const define = vi.fn((_id: string, _spec: { run(args: unknown): unknown }) => () => {});
    const say = vi.fn((text: string) => void order.push(text));
    const ctx = {
      store,
      eris: { say },
      runtime: { commands: { define, run } },
    } as unknown as ShellCtx;
    defineSummon(ctx);
    const summon = define.mock.calls[0]?.[1];
    if (!summon) throw new Error("desk.eris.summon was not registered");
    const list = waitingFor(store);
    list.add({ id: "held:h-1", kind: "held", name: "Morning brief", title: "Send mail" });
    list.add({ id: "failed:r-2", kind: "failed", name: "Backup" });

    await summon.run({});
    expect(order).toHaveLength(2);
    expect(order[0]).toContain("Send mail");
    expect(order[0]).toContain("Backup");
    expect(order[1]).toBe("desk.shell.talk");
    // A failed run, once listed, no longer waits; a held call waits until it is answered.
    expect(list.items().map((w) => w.id)).toEqual(["held:h-1"]);

    order.length = 0;
    list.remove("held:h-1");
    await summon.run({});
    expect(order).toEqual(["desk.shell.talk"]);
  });
});
