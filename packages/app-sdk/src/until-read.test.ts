// Commands held until the app has read what it keeps: the desk sends them as soon as the page greets.
import { describe, expect, it } from "vitest";
import { defineUiApp, untilRead } from "./index";
import { createTestHost } from "./testing/index";

/** An app that adds to a list it keeps in the store, and a store that takes `ms` to answer. */
async function lists(kept: unknown, ms = 5) {
  const store: Record<string, unknown> = { list: kept };
  const host = createTestHost({
    appId: "test.lists",
    handlers: {
      "store.get": async ({ key }) => {
        await new Promise((resolve) => setTimeout(resolve, ms));
        if (store[key] instanceof Error) throw store[key];
        return key in store ? { value: store[key] } : {};
      },
      "store.set": ({ key, value }) => {
        store[key] = value;
        return {};
      },
    },
  });
  const started: Array<Promise<unknown>> = [];
  await defineUiApp(
    {
      mount(ctx) {
        let list: string[] = [];
        const { commands, read } = untilRead(ctx.commands);
        commands.on("test.lists.add", async (args) => {
          list = [...list, (args as { item: string }).item];
          const at = list.length;
          await ctx.bridge.call("store.set", { key: "list", value: list });
          return at;
        });
        started.push(
          read(async () => {
            list = (await ctx.bridge.call("store.get", { key: "list" })).value as string[];
            return list.length;
          }),
        );
      },
    },
    host.transport,
  );
  return { host, store, started };
}

describe("untilRead", () => {
  it("holds a command that comes before the read, which then adds to what was kept", async () => {
    const { host, store } = await lists(["a", "b"]);
    expect(await host.command("test.lists.add", { item: "c" })).toBe(3);
    expect(store.list).toEqual(["a", "b", "c"]);
  });

  it("lets several waiting commands go in the order they came, and later ones at once", async () => {
    const { host, store, started } = await lists(["a"]);
    const early = ["b", "c", "d"].map((item) => host.command("test.lists.add", { item }));
    expect(await Promise.all(early)).toEqual([2, 3, 4]);
    expect(await Promise.all(started)).toEqual([1]);
    expect(await host.command("test.lists.add", { item: "e" })).toBe(5);
    expect(store.list).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("lets whoever read go on before the commands that waited", async () => {
    const order: string[] = [];
    const handlers: Array<(args: unknown) => unknown> = [];
    const { commands, read } = untilRead({
      on: (_name, handler) => {
        handlers.push(handler as never);
        return () => {};
      },
    });
    commands.on("test.lists.open", () => void order.push("opened"));
    const early = handlers[0]?.({});
    const start = async () => {
      await read(async () => void order.push("read"));
      order.push("back on screen");
    };
    await Promise.all([start(), early]);
    expect(order).toEqual(["read", "back on screen", "opened"]);
  });

  it("fails the waiting commands with why the read failed, and saves nothing", async () => {
    const { host, store, started } = await lists(new Error("the store is locked"));
    const early = host.command("test.lists.add", { item: "c" });
    await expect(started[0]).rejects.toThrow(/locked/);
    await expect(early).rejects.toThrow(/locked/);
    await expect(host.command("test.lists.add", { item: "d" })).rejects.toThrow(/locked/);
    expect(store.list).toBeInstanceOf(Error);
  });

  it("hands the handler its arguments and who called, and unregisters as commands do", async () => {
    const handlers = new Map<string, (args: unknown, invocation?: unknown) => unknown>();
    const { commands, read } = untilRead({
      on: (name, handler) => {
        handlers.set(name, handler as never);
        return () => void handlers.delete(name);
      },
    });
    const off = commands.on("test.lists.who", (args, invocation) => [args, invocation?.caller]);
    const early = handlers.get("test.lists.who")?.({ n: 1 }, { caller: "agent:eris" });
    await read(() => {});
    expect(await early).toEqual([{ n: 1 }, "agent:eris"]);
    off();
    expect(handlers.size).toBe(0);
  });
});
