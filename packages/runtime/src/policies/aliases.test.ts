import {
  type AppContributes,
  type AppInfo,
  BridgeClient,
  type BridgeEvent,
  browserStub,
  stubCommands,
} from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { AppCommands } from "../app-commands";
import { PolicyHub } from "../hub";
import { invokeAsEris } from "./agent-tool-test";
import { installAliases } from "./aliases";

/** An installed app of a kind, on, with what it contributes. */
function app(
  id: string,
  kind: "ui" | "view",
  contributes: AppContributes,
  enabled = true,
): AppInfo {
  const view = { id, version: "0.1.0", title: id, layout: { type: "list" as const } };
  return {
    id,
    status: "ready",
    enabled,
    builtIn: id.startsWith("desk."),
    revision: 1,
    manifest: {
      id,
      version: "0.1.0",
      kind,
      ...(kind === "ui" ? { entry: "ui/index.html" } : { view }),
      contributes,
    },
  };
}

/** The runtime's hub on a stub core with the registry, desk.views providing desk.views.open. */
async function setup() {
  const registry = stubCommands((event: BridgeEvent) => stub.emit(event));
  const stub = browserStub({ ...registry.handlers });
  const client = new BridgeClient(stub);
  const hub = new PolicyHub(client);
  const opened: Array<{ args: unknown; caller: string }> = [];
  await client.call(
    "cmd.register",
    { id: "desk.views.open", title: "Open a view" },
    { caller: "desk.views" },
  );
  client.onEvent((event) => {
    if (event.event !== "cmd.invoked" || event.data.id !== "desk.views.open") return;
    const { invocationId, args, caller } = event.data;
    opened.push({ args: args ?? {}, caller });
    void client.call(
      "cmd.answer",
      { invocationId, result: { shown: true } },
      { caller: "desk.views" },
    );
  });
  return { client, hub, registry, opened, aliases: installAliases({ hub }) };
}

const today = (enabled = true) =>
  app(
    "desk.today",
    "view",
    {
      commands: [
        {
          id: "desk.today.open",
          title: "Open today",
          keywords: ["today"],
          runs: { command: "desk.views.open", args: { id: "desk.today", params: { days: 1 } } },
        },
      ],
    },
    enabled,
  );

describe("aliases", () => {
  it("a contributed command with runs is the desk's while its app is on, and runs its target with its args, the caller's merged over them but for what opens", async () => {
    const { hub, registry, opened } = await setup();
    hub.apply([today()]);
    await hub.commands.settled();
    expect(registry.providerOf("desk.today.open")).toBe("desk");
    expect(hub.commands.list().find((c) => c.id === "desk.today.open")).toEqual({
      id: "desk.today.open",
      title: "Open today",
      keywords: ["today"],
      provider: "desk",
    });

    expect(await hub.commands.run("desk.today.open")).toEqual({ shown: true });
    await hub.commands.run("desk.today.open", { params: { days: 3 }, focus: true });
    // Not an object: the alias's own args.
    await hub.commands.run("desk.today.open", "today");
    // What opens is the alias's to say: a caller's id or view is dropped.
    await hub.commands.run("desk.today.open", { id: "desk.other", view: { id: "x" } });
    expect(opened).toEqual([
      { args: { id: "desk.today", params: { days: 1 } }, caller: "desk" },
      { args: { id: "desk.today", params: { days: 3 }, focus: true }, caller: "desk" },
      { args: { id: "desk.today", params: { days: 1 } }, caller: "desk" },
      { args: { id: "desk.today", params: { days: 1 } }, caller: "desk" },
    ]);
  });

  // #1993, ADR 0936: an alias runs as the desk, so a caller's notice, whose action the person's
  // press would run on the desk's word, stays out like what opens.
  it("drops a caller's notice, as it drops what opens", async () => {
    const { hub, opened } = await setup();
    hub.apply([today()]);
    await hub.commands.settled();
    const notice = { text: "Saved", action: { title: "Run", command: "endue.terminal.send" } };
    await hub.commands.run("desk.today.open", { notice, params: { days: 2 } });
    expect(opened).toEqual([{ args: { id: "desk.today", params: { days: 2 } }, caller: "desk" }]);
  });

  it("it goes when its app is turned off, and AppCommands does not register it as a UI app's", async () => {
    const { client, hub, registry, opened, aliases } = await setup();
    hub.apply([today()]);
    await hub.commands.settled();
    expect(hub.commands.has("desk.today.open")).toBe(true);
    hub.apply([today(false)]);
    await hub.commands.settled();
    expect(hub.commands.has("desk.today.open")).toBe(false);
    expect(registry.providerOf("desk.today.open")).toBeUndefined();

    // A UI app's command with runs is the desk's too; its other commands are the app's.
    const board = app("example.board", "ui", {
      commands: [
        {
          id: "example.board.open",
          title: "Open the board",
          runs: { command: "desk.views.open", args: { id: "example.board" } },
        },
        { id: "example.board.refresh", title: "Refresh the board" },
      ],
    });
    new AppCommands(client).mounted(board);
    hub.apply([board]);
    await hub.commands.settled();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await hub.commands.settled();
    expect(registry.providerOf("example.board.open")).toBe("desk");
    expect(registry.providerOf("example.board.refresh")).toBe("example.board");
    await hub.commands.run("example.board.open");
    expect(opened.at(-1)).toEqual({ args: { id: "example.board" }, caller: "desk" });

    aliases.dispose();
    await hub.commands.settled();
    expect(hub.commands.has("example.board.open")).toBe(false);
  });
});

it("keeps alias metadata and forwards the agent without replacing preset arguments", async () => {
  const { hub, client, opened } = await setup();
  hub.apply([
    app("example.board", "view", {
      commands: [
        {
          id: "example.board.open",
          title: "Open the board",
          description: "Open its view",
          agent: true,
          args: { type: "object" },
          runs: { command: "desk.views.open", args: { id: "example.board" } },
        },
      ],
    }),
  ]);
  await hub.commands.settled();
  const { commands } = await client.call("cmd.list", {
    scope: { permission: "cmd:invoke", ids: ["example.board.open"] },
  });
  expect(commands).toMatchObject([
    { description: "Open its view", agent: true, argsSchema: { type: "object" } },
  ]);
  expect(await invokeAsEris(client, "example.board.open", { id: "wrong", focus: true })).toEqual({
    shown: true,
  });
  expect(opened).toEqual([{ args: { id: "example.board", focus: true }, caller: "agent:eris" }]);
});

it("does not register an alias cycle", async () => {
  const { hub } = await setup();
  hub.apply([
    app("example.board", "view", {
      commands: [
        { id: "example.board.one", title: "One", runs: { command: "example.board.two" } },
        { id: "example.board.two", title: "Two", runs: { command: "example.board.one" } },
      ],
    }),
  ]);
  await hub.commands.settled();
  expect(hub.commands.has("example.board.one")).toBe(false);
  expect(hub.commands.has("example.board.two")).toBe(false);
});

it("keeps a built-in autoload alias available until the app is turned off", async () => {
  const { hub, client } = await setup();
  const dormant = {
    ...app(
      "endue.agents",
      "ui",
      {
        commands: [
          {
            id: "endue.agents.open",
            title: "Open Agents",
            description: "Open the Agents home",
            agent: true,
            runs: { command: "desk.apps.open", args: { app: "endue.agents" } },
          },
        ],
      },
      false,
    ),
    builtIn: true,
    autoStart: true,
  };
  hub.apply([dormant]);
  await hub.commands.settled();
  const { commands } = await client.call("cmd.list", {
    scope: { permission: "cmd:invoke", ids: ["endue.agents.open"] },
  });
  expect(commands).toMatchObject([{ id: "endue.agents.open", agent: true }]);
  hub.apply([{ ...dormant, autoStart: false }]);
  await hub.commands.settled();
  expect(hub.commands.has("endue.agents.open")).toBe(false);
});
