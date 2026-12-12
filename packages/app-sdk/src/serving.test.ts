// A program an app starts while serving an agent's command names that invocation in proc.spawn
// without the app passing it (ADR 0692); the person's commands and the app's own spawns name none.
import { describe, expect, it } from "vitest";
import { spawnFor } from "./commands";
import { type AppContext, defineUiApp } from "./index";
import { createTestHost } from "./testing/index";

const SCOPE = { permission: "proc:spawn" as const, commands: ["git"] };

/** The app's spawn of git: the core is not here, so a refusal is expected and ignored. */
const spawnGit = (ctx: AppContext) =>
  ctx.bridge.call("proc.spawn", { command: "git", args: ["status"], scope: SCOPE }).catch(() => {});

async function gitApp() {
  const host = createTestHost({ appId: "endue.git" });
  let release: () => void = () => {};
  const ctx = await defineUiApp(
    {
      mount(ctx) {
        ctx.commands.on("endue.git.status", async () => {
          // After an await, as a real handler spawns.
          await new Promise<void>((done) => {
            release = done;
          });
          await spawnGit(ctx);
          return "clean";
        });
      },
    },
    host.transport,
  );
  const spawns = () =>
    host.calls
      .filter((call) => call.method === "proc.spawn")
      .map((call) => (call.params as { invocationId?: string }).invocationId);
  const invoke = async (caller: string, invocationId: string, onBehalfOf?: string) => {
    host.emit({
      event: "cmd.invoked",
      data: { id: "endue.git.status", invocationId, caller, ...(onBehalfOf ? { onBehalfOf } : {}) },
    });
    await host.settle();
  };
  return { host, ctx, spawns, invoke, release: () => release() };
}

describe("a spawn while serving a command", () => {
  it("names the agent's invocation the handler serves, without the app passing it", async () => {
    const { host, spawns, invoke, release } = await gitApp();
    await invoke("agent:eris", "i-7");
    release();
    await host.settle();
    expect(spawns()).toEqual(["i-7"]);
  });

  it("names it for a call made on an agent's behalf", async () => {
    const { host, spawns, invoke, release } = await gitApp();
    await invoke("endue.notes", "i-8", "agent:eris");
    release();
    await host.settle();
    expect(spawns()).toEqual(["i-8"]);
  });

  it("names none for the person's command, nor once the answer has gone", async () => {
    const { host, ctx, spawns, invoke, release } = await gitApp();
    await invoke("desk", "i-9");
    release();
    await host.settle();
    await invoke("agent:eris", "i-10");
    release();
    await host.settle();
    await spawnGit(ctx);
    await host.settle();
    expect(spawns()).toEqual([undefined, "i-10", undefined]);
  });

  it("names the app's own spawn while an agent's command is served, which narrows it", async () => {
    const { host, ctx, spawns, invoke, release } = await gitApp();
    await invoke("agent:eris", "i-11");
    await spawnGit(ctx);
    release();
    await host.settle();
    expect(spawns()).toEqual(["i-11", "i-11"]);
  });
});

describe("spawnFor", () => {
  it("keeps an invocation the app names and leaves other calls alone", () => {
    const named = { command: "claude", invocationId: "i-1" };
    expect(spawnFor("proc.spawn", named, "i-2")).toBe(named);
    const read = { path: "~/a.md" };
    expect(spawnFor("fs.read", read, "i-2")).toBe(read);
    expect(spawnFor("proc.spawn", { command: "git" }, undefined)).toEqual({ command: "git" });
    expect(spawnFor("proc.spawn", { command: "git" }, "i-2")).toEqual({
      command: "git",
      invocationId: "i-2",
    });
  });
});
