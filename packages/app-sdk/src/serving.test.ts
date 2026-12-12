// A program an app starts while serving a command of an agent, an MCP server or a routine names
// that invocation in proc.spawn without the app passing it, or every one it may serve when the SDK
// cannot tell which (ADR 0692); the person's commands and the app's own spawns name none.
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

describe("overlapping handlers", () => {
  /** An app whose handler spawns git once before its first await and once after `release(id)`. */
  async function overlapping() {
    const host = createTestHost({ appId: "endue.git" });
    const releases = new Map<string, () => void>();
    await defineUiApp(
      {
        mount(ctx) {
          ctx.commands.on("endue.git.status", async (_args, invocation) => {
            const id = invocation?.invocationId ?? "";
            void spawnGit(ctx);
            await new Promise<void>((done) => releases.set(id, done));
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
        .map((call) => {
          const { invocationId, alsoServing } = call.params as {
            invocationId?: string;
            alsoServing?: string[];
          };
          return [invocationId, ...(alsoServing ?? [])];
        });
    const invoke = async (caller: string, invocationId: string) => {
      host.emit({ event: "cmd.invoked", data: { id: "endue.git.status", invocationId, caller } });
      await host.settle();
    };
    const release = async (id: string) => {
      releases.get(id)?.();
      await host.settle();
    };
    return { spawns, invoke, release };
  }

  it("name exactly the invocation each serves before its first await", async () => {
    const { spawns, invoke } = await overlapping();
    await invoke("agent:eris", "i-1");
    await invoke("agent:other", "i-2");
    expect(spawns()).toEqual([["i-1"], ["i-2"]]);
  });

  it("name all of them after an await, never only the newest", async () => {
    const { spawns, invoke, release } = await overlapping();
    await invoke("agent:eris", "i-1");
    await invoke("agent:other", "i-2");
    await release("i-1");
    await release("i-2");
    // i-1's spawn after its await cannot be told from i-2's: both; then only i-2 is left.
    expect(spawns().slice(2)).toEqual([["i-2", "i-1"], ["i-2"]]);
  });

  it("name an MCP server's and a routine's invocation as an agent's", async () => {
    const { spawns, invoke, release } = await overlapping();
    await invoke("mcp:files", "i-3");
    await invoke("routine:nightly", "i-4");
    await release("i-3");
    expect(spawns()).toEqual([["i-3"], ["i-4"], ["i-4", "i-3"]]);
  });

  it("name none before the person's handler awaits, even while an agent's is served", async () => {
    const { spawns, invoke } = await overlapping();
    await invoke("agent:eris", "i-5");
    await invoke("desk", "i-6");
    expect(spawns()).toEqual([["i-5"], [undefined]]);
  });
});

describe("spawnFor", () => {
  it("keeps an invocation the app names and leaves other calls alone", () => {
    const named = { command: "claude", invocationId: "i-1" };
    expect(spawnFor("proc.spawn", named, ["i-2", "i-3"])).toBe(named);
    const read = { path: "~/a.md" };
    expect(spawnFor("fs.read", read, ["i-2"])).toBe(read);
    expect(spawnFor("proc.spawn", { command: "git" }, [])).toEqual({ command: "git" });
    expect(spawnFor("proc.spawn", { command: "git" }, ["i-2"])).toEqual({
      command: "git",
      invocationId: "i-2",
    });
    expect(spawnFor("proc.spawn", { command: "git" }, ["i-3", "i-2"])).toEqual({
      command: "git",
      invocationId: "i-3",
      alsoServing: ["i-2"],
    });
  });
});
