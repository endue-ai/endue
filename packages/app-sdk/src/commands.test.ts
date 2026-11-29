import { describe, expect, it } from "vitest";
import { CommandFailed, defineUiApp, isDeskKey } from "./index";
import { createTestHost } from "./testing/index";

describe("commands", () => {
  it("answers a request the desk sends with what the handler returns", async () => {
    const host = createTestHost({ appId: "desk.palette" });
    await defineUiApp(
      {
        mount(ctx) {
          ctx.commands.on("desk.files.visit", async (args) => (args as { path: string }).path);
        },
      },
      host.transport,
    );
    expect(await host.command("desk.files.visit", { path: "~/a.md" })).toBe("~/a.md");
    await expect(host.command("desk.files.nothing")).rejects.toThrow(/unknown_command/);
  });

  it("answers its own registered commands through the registry (cmd.invoked, cmd.answer)", async () => {
    const host = createTestHost({ appId: "desk.palette" });
    const ctx = await defineUiApp(
      {
        mount(ctx) {
          ctx.commands.on("desk.palette.pick", (args) => (args as { items: string[] }).items[1]);
        },
      },
      host.transport,
    );
    await ctx.bridge.call("cmd.register", { id: "desk.palette.pick", title: "Pick one" });
    expect(await host.invoke("desk.palette.pick", { items: ["a", "b"] })).toBe("b");
    expect(host.calls.map((c) => c.method)).toEqual(["cmd.register", "cmd.answer"]);
  });

  it("hands the handler who invoked it, and nothing for a request the desk sends", async () => {
    const host = createTestHost({ appId: "desk.palette" });
    const heard: unknown[] = [];
    const ctx = await defineUiApp(
      {
        mount(ctx) {
          ctx.commands.on("desk.palette.pick", (_args, invocation) => {
            heard.push(invocation);
            return "ok";
          });
        },
      },
      host.transport,
    );
    await ctx.bridge.call("cmd.register", { id: "desk.palette.pick", title: "Pick one" });
    await host.invoke("desk.palette.pick", {});
    await host.command("desk.palette.pick", {});
    expect(heard).toEqual([{ invocationId: expect.any(String), caller: "desk" }, undefined]);
  });

  it("hands the provider the approved invocation context", async () => {
    const host = createTestHost({ appId: "endue.terminal" });
    const heard: unknown[] = [];
    await defineUiApp(
      {
        mount(ctx) {
          ctx.commands.on("endue.terminal.run", (_args, invocation) => heard.push(invocation));
        },
      },
      host.transport,
    );
    host.emit({
      event: "cmd.invoked",
      data: {
        id: "endue.terminal.run",
        invocationId: "i-1",
        caller: "agent:eris",
        approved: true,
      },
    });
    await host.settle();
    expect(heard).toEqual([{ invocationId: "i-1", caller: "agent:eris", approved: true }]);
  });

  it("runs and lists the registry's commands (cmd.invoke, cmd.list)", async () => {
    const host = createTestHost({
      appId: "endue.eris",
      commands: { "desk.theme.toggle": () => "light" },
    });
    const ctx = await defineUiApp({ mount() {} }, host.transport);
    expect(await ctx.commands.run("desk.theme.toggle")).toBe("light");
    expect(await ctx.commands.list()).toEqual([
      { id: "desk.theme.toggle", title: "desk.theme.toggle", keywords: [], provider: "desk" },
    ]);
    const failure = await ctx.commands.run("desk.nope.run").catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(CommandFailed);
    expect(failure).toMatchObject({ code: "unknown_command" });
    expect(host.ran.map((r) => r.name)).toEqual(["desk.theme.toggle", "desk.nope.run"]);
  });

  it("lists the agent commands its grants cover as tools (cmd.tools, ADR 0088)", async () => {
    const host = createTestHost({
      appId: "endue.git",
      grants: [{ permission: "cmd:invoke", ids: ["endue.git.*"] }],
    });
    const ctx = await defineUiApp({ mount() {} }, host.transport);
    const state = {
      id: "endue.git.state",
      title: "Git: state",
      description: "The branch and the changed files.",
      agent: true,
      readOnly: true,
    };
    await ctx.bridge.call("cmd.register", state);
    await ctx.bridge.call("cmd.register", { id: "endue.git.open", title: "Git: open" });
    const tools = await ctx.commands.tools();
    expect(tools.map((t) => [t.name, t.readOnly, t.granted])).toEqual([
      ["endue_git_state", true, true],
    ]);
    expect(await ctx.commands.tools("push")).toEqual([]);
  });
});

describe("surface and theme", () => {
  it("shows and hides its surface", async () => {
    const host = createTestHost({ appId: "desk.palette" });
    const ctx = await defineUiApp({ mount() {} }, host.transport);
    expect(host.visible).toBeUndefined();
    ctx.surface.show();
    expect(host.visible).toBe(true);
    ctx.surface.hide();
    expect(host.visible).toBe(false);
  });

  it("hands listeners the theme in force", async () => {
    const host = createTestHost({ appId: "example.notes" });
    const ctx = await defineUiApp({ mount() {} }, host.transport);
    const seen: string[] = [];
    ctx.theme.on((theme) => seen.push(theme.scheme));
    host.theme({ scheme: "light", contrast: "high", reducedMotion: true, variables: {} });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toEqual(["light"]);
    expect(ctx.theme.get()?.contrast).toBe("high");
  });
});

describe("isDeskKey", () => {
  const key = (
    k: string,
    mods: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {},
  ) => ({
    key: k,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...mods,
  });

  it("passes chords and Escape to the desk and keeps typing in the app", () => {
    expect(isDeskKey(key("k", { metaKey: true }))).toBe(true);
    expect(isDeskKey(key("Escape"))).toBe(true);
    expect(isDeskKey(key("k"))).toBe(false);
    expect(isDeskKey(key("K", { shiftKey: true }))).toBe(false);
  });
});
