import {
  BridgeClient,
  type BridgeEvent,
  browserStub,
  type StubCommands,
  stubCommands,
} from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { type CommandCaller, CommandError, Commands, needsOf } from "./commands";

/** A runtime-side Commands on a stub core that keeps the registry, and a client for apps. */
function setup(): { commands: Commands; client: BridgeClient; registry: StubCommands } {
  const registry = stubCommands((event: BridgeEvent) => stub.emit(event));
  const stub = browserStub({ ...registry.handlers });
  const client = new BridgeClient(stub);
  return { commands: new Commands(client), client, registry };
}

/** An app that provides `id` and answers every invocation with `answer(args)`. */
async function provide(
  client: BridgeClient,
  app: string,
  id: string,
  answer: (args: unknown) => unknown,
) {
  await client.call("cmd.register", { id, title: id }, { caller: app });
  client.onEvent((event) => {
    if (event.event !== "cmd.invoked" || event.data.id !== id) return;
    const { invocationId, args } = event.data;
    void Promise.resolve()
      .then(() => answer(args))
      .then(
        (result) => client.call("cmd.answer", { invocationId, result }, { caller: app }),
        (e: Error) =>
          client.call(
            "cmd.answer",
            { invocationId, error: { code: "cancelled", message: e.message } },
            { caller: app },
          ),
      );
  });
}

describe("what a command needs before it runs", () => {
  it("nothing, args a person can type, or a structure only a key or an agent can give", () => {
    expect(needsOf(undefined)).toBeUndefined();
    expect(needsOf({ type: "object", properties: { name: { type: "string" } } })).toBeUndefined();
    expect(needsOf({ properties: { name: { type: "string" } }, required: ["name"] })).toBe("args");
    expect(
      needsOf({
        properties: { on: { type: "boolean" }, n: { type: "integer" } },
        required: ["on", "n"],
      }),
    ).toBe("args");
    expect(needsOf({ properties: { ids: { type: "array" } }, required: ["ids"] })).toBe(
      "structure",
    );
    expect(needsOf({ properties: { at: { type: ["object", "null"] } }, required: ["at"] })).toBe(
      "structure",
    );
  });
});

describe("Commands", () => {
  it("keeps the last 64 answers nobody waits for yet, and no more", async () => {
    let invocationId = "";
    const stub = browserStub({ "cmd.undo": () => ({ invocationId }) });
    const commands = new Commands(new BridgeClient(stub));
    for (let i = 0; i < 1000; i++) {
      const data = { id: "desk.x", invocationId: `i-${i}`, caller: "desk", ok: true };
      stub.emit({ event: "cmd.answered", data });
    }
    const kept = async (i: number) => {
      invocationId = `i-${i}`;
      const later = new Promise((resolve) => setTimeout(resolve, 0, "gone"));
      return Promise.race([commands.stack("cmd.undo"), later]);
    };
    expect(await kept(999)).not.toBe("gone");
    expect(await kept(936)).not.toBe("gone");
    expect(await kept(935)).toBe("gone");
  });

  it("offers a built-in to agents with what it says of itself (ADR 0088)", async () => {
    const { commands, client } = setup();
    commands.define("desk.buffers.list", {
      title: "List open buffers",
      owner: "desk",
      run: () => [],
      agent: { description: "What is open on the desk.", readOnly: true },
    });
    commands.define("desk.keys.quit", { title: "Quit", owner: "desk", run: () => null });
    await commands.settled();
    const { tools } = await client.call("cmd.tools", {});
    expect(tools).toEqual([
      {
        name: "desk_buffers_list",
        command: "desk.buffers.list",
        title: "List open buffers",
        description: "What is open on the desk.",
        readOnly: true,
        provider: "desk",
        granted: true,
      },
    ]);
  });

  it("registers an irreversible desk command independently of agent metadata", async () => {
    const { commands, client } = setup();
    commands.define("desk.example.clear", {
      title: "Clear examples",
      owner: "desk",
      run: () => undefined,
      irreversible: true,
    });
    commands.define("desk.example.archive", {
      title: "Archive examples",
      owner: "desk",
      run: () => undefined,
      agent: { description: "Archive the examples.", irreversible: true },
    });
    await commands.settled();
    expect(commands.list()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "desk.example.clear", irreversible: true }),
        expect.objectContaining({ id: "desk.example.archive", irreversible: true }),
      ]),
    );
    const { tools } = await client.call("cmd.tools", {});
    expect(tools).toHaveLength(1);
    expect(tools[0]).toMatchObject({ command: "desk.example.archive", irreversible: true });
    await client.call(
      "cmd.register",
      { id: "example.notes.share", title: "Share", irreversible: true },
      { caller: "example.notes" },
    );
    const { commands: app } = await client.call("cmd.list", {
      scope: { permission: "cmd:invoke", ids: ["example.notes.share"] },
    });
    expect(app).toHaveLength(1);
    expect(app[0]?.irreversible).toBeUndefined();
  });

  it("knows which registered commands only read, as a proposed view's source must (ADR 0367)", async () => {
    const { commands, client } = setup();
    const notes = { caller: "example.notes" };
    await client.call(
      "cmd.register",
      { id: "example.notes.list", title: "List", readOnly: true },
      notes,
    );
    await client.call("cmd.register", { id: "example.notes.send", title: "Send" }, notes);
    commands.retitle();
    await commands.settled();
    expect(commands.has("example.notes.send")).toBe(true);
    expect(commands.readOnly("example.notes.list")).toBe(true);
    expect(commands.readOnly("example.notes.send")).toBe(false);
    expect(commands.readOnly("example.notes.gone")).toBe(false);
  });

  it("registers a built-in while its owner is on, and runs it through the registry", async () => {
    const { commands, registry } = setup();
    commands.define("desk.buffers.next", { title: "Next", owner: "desk.buffers", run: () => 1 });
    commands.define("desk.keys.quit", { title: "Quit", owner: "desk", run: (_args, from) => from });
    await commands.settled();
    expect(commands.list().map((c) => [c.id, c.provider])).toEqual([["desk.keys.quit", "desk"]]);
    await expect(commands.run("desk.buffers.next")).rejects.toMatchObject({
      code: "unknown_command",
    });
    commands.setActive(["desk.buffers"]);
    await commands.settled();
    expect(registry.providerOf("desk.buffers.next")).toBe("desk");
    expect(await commands.run("desk.buffers.next")).toBe(1);
    expect(await commands.run("desk.keys.quit")).toEqual({});
    commands.setActive([]);
    await commands.settled();
    expect(commands.has("desk.buffers.next")).toBe(false);
  });

  it("runs an app's command and hands back its answer", async () => {
    const { commands, client } = setup();
    await provide(client, "example.notes", "example.notes.new", (args) => ({ made: args }));
    await commands.settled();
    expect(commands.providerOf("example.notes.new")).toBe("example.notes");
    const runs: unknown[] = [];
    commands.onRun((run) => runs.push(run));
    expect(await commands.run("example.notes.new", { title: "a" })).toEqual({
      made: { title: "a" },
    });
    expect(runs).toEqual([{ id: "example.notes.new", args: { title: "a" }, ok: true }]);
  });

  it("tells a built-in which app invoked it", async () => {
    const { commands, client } = setup();
    commands.define("desk.buffers.open", {
      title: "Open",
      owner: "desk",
      run: (_args, from) => from.caller,
    });
    await commands.settled();
    const answers: Array<{ invocationId: string }> = [];
    client.onEvent((e) => {
      if (e.event === "cmd.answered") answers.push(e.data);
    });
    const { invocationId } = await client.call(
      "cmd.invoke",
      { id: "desk.buffers.open", scope: { permission: "cmd:invoke", ids: ["*"] } },
      { caller: "example.notes" },
    );
    await expect.poll(() => answers.length).toBe(1);
    const answer = answers[0];
    expect(answer?.invocationId).toBe(invocationId);
    expect(answer).toMatchObject({ ok: true, result: "example.notes", caller: "example.notes" });
  });

  it("tells a watcher of each built-in the core asks it to run, who asked, and what it answered", async () => {
    const { commands, client } = setup();
    commands.define("desk.windows.move", {
      title: "Move",
      owner: "desk",
      run: (args) => ({ window: (args as { window?: string }).window ?? "in-use", x: 40 }),
    });
    commands.define("desk.files.save", {
      title: "Save",
      owner: "desk",
      run: () => {
        throw new Error("disk full");
      },
    });
    await commands.settled();
    const seen: unknown[] = [];
    const off = commands.watchRuns((run) => {
      seen.push(run);
      return (result) => seen.push(result);
    });
    const all = { permission: "cmd:invoke" as const, ids: ["*"] };
    const ask = (id: string, args: Record<string, unknown>, caller: string) =>
      client.call("cmd.invoke", { id, args, scope: all }, { caller });
    await ask("desk.windows.move", { window: "w1", x: 40 }, "agent:eris");
    await expect.poll(() => seen.length).toBe(2);
    expect(seen).toEqual([
      { id: "desk.windows.move", args: { window: "w1", x: 40 }, caller: "agent:eris" },
      { window: "w1", x: 40 },
    ]);
    // The person's own run is heard too, as the desk's; a command that fails answers nothing.
    await commands.run("desk.windows.move");
    await commands.run("desk.files.save").catch(() => undefined);
    expect(seen.slice(2)).toEqual([
      { id: "desk.windows.move", args: undefined, caller: "desk" },
      { window: "in-use", x: 40 },
      { id: "desk.files.save", args: undefined, caller: "desk" },
    ]);
    off();
    await commands.run("desk.windows.move");
    expect(seen).toHaveLength(5);
  });

  it("tells a watcher of the apps' runs of theirs alone, with what each answered", async () => {
    const { commands, client } = setup();
    commands.define("desk.windows.move", { title: "Move", owner: "desk", run: () => ({}) });
    const app = "endue.computer";
    await client.call("cmd.register", { id: `${app}.click`, title: "Click" }, { caller: app });
    await commands.settled();
    const seen: unknown[] = [];
    const off = commands.watchApps((run) => {
      seen.push(run);
      return (result) => seen.push(result);
    });
    const all = { permission: "cmd:invoke" as const, ids: ["*"] };
    const ask = (id: string, args: Record<string, unknown>) =>
      client.call("cmd.invoke", { id, args, scope: all }, { caller: "agent:eris" });
    await ask("desk.windows.move", {});
    const { invocationId } = await ask(`${app}.click`, { x: 1 });
    await expect
      .poll(() => seen)
      .toEqual([{ id: `${app}.click`, args: { x: 1 }, caller: "agent:eris" }]);
    const result = { app: { name: "Mail" } };
    await client.call("cmd.answer", { invocationId, result }, { caller: app });
    await expect.poll(() => seen.at(-1)).toEqual(result);
    // A run that failed answers nothing.
    const failed = await ask(`${app}.click`, { x: 2 });
    const error = { code: "failed" as const, message: "gone" };
    await client.call("cmd.answer", { ...failed, error }, { caller: app });
    await ask("desk.windows.move", {});
    expect(seen).toHaveLength(3);
    off();
    await ask(`${app}.click`, { x: 3 });
    expect(seen).toHaveLength(3);
  });

  it("tells a built-in the invocation it answers when another caller made it, so it can name it", async () => {
    const { commands, client } = setup();
    const heard: CommandCaller[] = [];
    commands.define("desk.agents.work", {
      title: "Work",
      owner: "desk",
      run: (_args, from) => {
        heard.push(from);
      },
    });
    await commands.settled();
    const all = { permission: "cmd:invoke" as const, ids: ["*"] };
    const { invocationId } = await client.call(
      "cmd.invoke",
      { id: "desk.agents.work", args: {}, scope: all },
      { caller: "agent:eris" },
    );
    await commands.run("desk.agents.work");
    await expect.poll(() => heard.length).toBe(2);
    // The person's own run names none: what it asks is theirs.
    expect(heard).toEqual([{ caller: "agent:eris", invocationId }, {}]);
  });

  it("turns a failed or cancelled answer into a CommandError with its code", async () => {
    const { commands, client } = setup();
    commands.define("desk.files.save", {
      title: "Save",
      owner: "desk",
      run: () => {
        throw new Error("disk full");
      },
    });
    await provide(client, "desk.palette", "desk.palette.pick", () => {
      throw new Error("nothing was picked");
    });
    await commands.settled();
    const failed = await commands.run("desk.files.save").catch((e: unknown) => e);
    expect(failed).toBeInstanceOf(CommandError);
    expect(failed).toMatchObject({ code: "failed", message: "desk.files.save: disk full" });
    await expect(commands.run("desk.palette.pick")).rejects.toMatchObject({ code: "cancelled" });
  });
});
