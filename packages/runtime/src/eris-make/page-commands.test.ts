// The page of an app Eris makes answers the commands it declares with desk.on (#1999, ADR 0947):
// each handler goes to the SDK's ctx.commands.on under the app's own id, set when the page is
// connected if it was called before, and taken back when the page lets it go. The SDK answers the
// handler's result, or what it throws, as the command's (app-sdk's commands tests).
import { describe, expect, it } from "vitest";
import { DESK_OBJECT } from "./page";

type Handler = (args: unknown, invocation?: unknown) => unknown;

/** The page's desk object, as its classic script makes it, and a context to connect it with. */
function page(appId = "local.todo") {
  const win: { desk?: Record<string, (...args: never[]) => unknown> } = {};
  const code = DESK_OBJECT.replace(/^<script>/, "").replace(/<\/script>$/, "");
  new Function("window", code)(win);
  const handlers = new Map<string, Handler>();
  // store.get answers when the test lets it: `kept` releases it, `broken` fails it.
  let release: (value: unknown) => void = () => {};
  let fail: (why: Error) => void = () => {};
  const read = new Promise((resolve, reject) => {
    release = resolve;
    fail = reject;
  });
  const ctx = {
    appId,
    bridge: {
      call: async (method: string) => (method === "store.get" ? { value: await read } : {}),
    },
    commands: {
      on: (id: string, handler: Handler) => {
        handlers.set(id, handler);
        return () => handlers.delete(id);
      },
    },
  };
  const desk = win.desk as unknown as {
    on(name: string, handler: Handler): () => void;
    load(name: string, fallback: unknown): Promise<unknown>;
    connect(ctx: unknown): void;
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  return { desk, ctx, handlers, settle, kept: release, broken: fail };
}

describe("desk.on in the page of an app Eris makes", () => {
  it("sets a handler under the app's id once the page is connected, when it was called before", async () => {
    const { desk, ctx, handlers, settle } = page();
    desk.on("add-task", (args) => ({ added: (args as { text: string }).text }));
    await settle();
    expect(handlers.size).toBe(0);
    desk.connect(ctx);
    await settle();
    expect([...handlers.keys()]).toEqual(["local.todo.add-task"]);
    expect(await handlers.get("local.todo.add-task")?.({ text: "우유" }, {})).toEqual({
      added: "우유",
    });
  });

  it("sets one after the page is connected too, and takes the app's full id as it is", async () => {
    const { desk, ctx, handlers, settle } = page("local.todo-2");
    desk.connect(ctx);
    desk.on("local.todo-2.clear", () => "cleared");
    desk.on("count", () => 3);
    await settle();
    expect([...handlers.keys()].sort()).toEqual(["local.todo-2.clear", "local.todo-2.count"]);
    // Another app's id is a name under this app's, never that app's command.
    desk.on("local.todo.add-task", () => 0);
    await settle();
    expect(handlers.has("local.todo.add-task")).toBe(false);
    expect(handlers.has("local.todo-2.local.todo.add-task")).toBe(true);
  });

  it("passes what the handler throws on, for the SDK to answer as the failure", async () => {
    const { desk, ctx, handlers, settle } = page();
    desk.on("add-task", () => {
      throw new Error("The list is full.");
    });
    desk.on("later", async () => {
      throw new Error("Not now.");
    });
    desk.connect(ctx);
    await settle();
    await expect(handlers.get("local.todo.add-task")?.({}, {})).rejects.toThrow(
      "The list is full.",
    );
    await expect(handlers.get("local.todo.later")?.({}, {})).rejects.toThrow("Not now.");
  });

  it("a handler let go before or after the page is connected answers nothing", async () => {
    const { desk, ctx, handlers, settle } = page();
    const before = desk.on("add-task", () => 1);
    before();
    const after = desk.on("clear", () => 2);
    desk.connect(ctx);
    await settle();
    expect([...handlers.keys()]).toEqual(["local.todo.clear"]);
    after();
    expect(handlers.size).toBe(0);
  });

  it("a command that comes while the page reads its store waits for the read and what the page does with it", async () => {
    const { desk, ctx, handlers, settle, kept } = page();
    // Her script, as the make tool asks: the handler first, then the read.
    const tasks: string[] = [];
    desk.on("add-task", (args) => {
      tasks.push((args as { text: string }).text);
      return { count: tasks.length };
    });
    const loading = desk.load("tasks", []).then((list) => tasks.push(...(list as string[])));
    desk.connect(ctx);
    await settle();
    const answer = handlers.get("local.todo.add-task")?.({ text: "Buy milk" }, {});
    await settle();
    expect(tasks).toEqual([]);
    kept(["Call home", "Pay rent"]);
    await loading;
    // Added to the kept list, never to an empty one that would be saved over it (#2012).
    expect(await answer).toEqual({ count: 3 });
    expect(tasks).toEqual(["Call home", "Pay rent", "Buy milk"]);
  });

  it("a read that fails fails the command that waited for it, and the handler never runs", async () => {
    const { desk, ctx, handlers, settle, broken } = page();
    let ran = false;
    desk.on("add-task", () => {
      ran = true;
    });
    void desk.load("tasks", []).catch(() => {});
    desk.connect(ctx);
    await settle();
    const answer = handlers.get("local.todo.add-task")?.({}, {});
    broken(new Error("store unavailable"));
    await expect(answer).rejects.toThrow(/could not read what it keeps: store unavailable/);
    expect(ran).toBe(false);
  });

  it("a page that reads nothing answers at once, and a command after the read does not wait", async () => {
    const { desk, ctx, handlers, settle, kept } = page();
    desk.on("count", () => 0);
    desk.connect(ctx);
    await settle();
    expect(await handlers.get("local.todo.count")?.({}, {})).toBe(0);
    kept([]);
    await desk.load("tasks", []);
    await settle();
    expect(await handlers.get("local.todo.count")?.({}, {})).toBe(0);
  });

  it("a read that works after one that failed lets the commands go again", async () => {
    const win: { desk?: unknown } = {};
    new Function("window", DESK_OBJECT.replace(/^<script>/, "").replace(/<\/script>$/, ""))(win);
    const desk = win.desk as {
      on(name: string, handler: Handler): () => void;
      load(name: string, fallback: unknown): Promise<unknown>;
      connect(ctx: unknown): void;
    };
    const handlers = new Map<string, Handler>();
    let calls = 0;
    desk.connect({
      appId: "local.todo",
      bridge: {
        call: async () => {
          calls += 1;
          if (calls === 1) throw new Error("store unavailable");
          return { value: ["Call home"] };
        },
      },
      commands: { on: (id: string, handler: Handler) => handlers.set(id, handler) },
    });
    desk.on("count", () => 1);
    await desk.load("tasks", []).catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    await expect(handlers.get("local.todo.count")?.({}, {})).rejects.toThrow(/could not read/);
    expect(await desk.load("tasks", [])).toEqual(["Call home"]);
    expect(await handlers.get("local.todo.count")?.({}, {})).toBe(1);
  });
  it("lists the commands it answers for the trial, each once, and forgets one it let go (ADR 0958)", async () => {
    const { desk, ctx, settle } = page();
    const answers = () => (desk as unknown as { answers(): string[] }).answers();
    const first = desk.on("add-task", () => 1);
    const second = desk.on("add-task", () => 2);
    desk.on("count", () => 0);
    expect(answers()).toEqual([]);
    desk.connect(ctx);
    await settle();
    expect(answers()).toEqual(["local.todo.add-task", "local.todo.count"]);
    first();
    expect(answers()).toEqual(["local.todo.add-task", "local.todo.count"]);
    second();
    second();
    expect(answers()).toEqual(["local.todo.count"]);
    // One let go before the page was connected never counts.
    const gone = desk.on("later", () => 0);
    gone();
    await settle();
    expect(answers()).toEqual(["local.todo.count"]);
  });
});
