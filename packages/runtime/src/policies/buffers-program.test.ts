// desk.buffers and a terminal's program that runs (ADR 1005): what works in a buffer has a name
// its app tells, the person's own close of such a session is the terminal's to ask about over its
// pane, an agent's is asked about in the talk line as before, and programs the person already said
// end are not asked about again while what could be saved still is.
import type { AppManifest } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { browserCore } from "../bridge/core";
import { type Buffer, programOf, runsProgram } from "../buffers";
import { PolicyHub } from "../hub";
import { invokeAsEris } from "./agent-tool-test";
import { installBuffers } from "./buffers";
import type { DeskContext } from "./context";

const TERMINAL = "endue.terminal";
const NOTES = "test.notes";

interface Asked {
  title: string;
  items: Array<{ id: string; label: string }>;
}

/** desk.buffers with a palette that answers `answers` in turn; the terminal's close when `terminal`. */
async function desk(answers: Array<string | undefined>, options: { terminal?: boolean } = {}) {
  const manifests: AppManifest[] = [{ id: "desk.buffers", kind: "policy", version: "0.1.0" }];
  const core = browserCore({ manifests });
  const hub = new PolicyHub(core.client);
  const request = vi.fn(async (_app: string, _command: string, _args?: unknown) => null);
  const ctx = {
    hub,
    bridge: core.client,
    surfaces: { show: vi.fn() },
    request,
    mounted: () => true,
    launch: async () => {},
    whenReady: async () => {},
    unmount: vi.fn(),
  } as unknown as DeskContext;
  const policy = installBuffers(ctx, { focus: vi.fn() });
  const asked: Asked[] = [];
  hub.commands.define("desk.palette.pick", {
    title: "Pick",
    owner: "desk",
    run: (args) => {
      asked.push(args as Asked);
      return answers.shift();
    },
  });
  const saved: string[] = [];
  hub.commands.define("desk.files.save", {
    title: "Save the file",
    owner: "desk",
    run: (args) => {
      const id = (args as { buffer: string }).buffer;
      saved.push(id);
      policy.buffers.update(id, { modified: false });
      return id;
    },
  });
  const closes: unknown[] = [];
  if (options.terminal) {
    hub.commands.define("endue.terminal.close", {
      title: "Close terminal",
      // The desk's own here, so that it is registered: in the app it is the terminal's.
      owner: "desk",
      run: (args) => {
        closes.push(args);
        return null;
      },
    });
  }
  hub.apply(core.apps);
  await hub.commands.settled();
  const add = (id: string, app: string, modified: boolean, more: Partial<Buffer> = {}): Buffer =>
    policy.buffers.add({ id, name: id, app, modified, surface: false, ...more });
  return { core, hub, ctx, policy, list: policy.buffers, request, asked, saved, closes, add };
}

const labels = (asked: Asked | undefined) => asked?.items.map((item) => item.label);

describe("a buffer that is a program", () => {
  it("is a terminal's session, and runs while it is modified", () => {
    const session = { app: TERMINAL, surface: false };
    expect(programOf(session)).toBe(true);
    expect(runsProgram({ ...session, modified: true })).toBe(true);
    expect(runsProgram({ ...session, modified: false })).toBe(false);
    // The terminal's own surface is its window, and another app's unsaved file is a file.
    expect(programOf({ app: TERMINAL, surface: true })).toBe(false);
    expect(runsProgram({ app: TERMINAL, surface: true, modified: true })).toBe(false);
    expect(runsProgram({ app: NOTES, surface: false, modified: true })).toBe(false);
  });
});

describe("what works in a buffer, by name", () => {
  it("is what its app told, kept while it works and dropped once it does not", async () => {
    const d = await desk([]);
    d.add("shell", TERMINAL, false);
    const update = (args: Record<string, unknown>) =>
      d.hub.commands.run("desk.buffers.update", { id: "shell", ...args });
    await update({ modified: true });
    expect(d.list.get("shell")).not.toHaveProperty("work");
    await update({ modified: true, work: "npm" });
    expect(d.list.get("shell")?.work).toBe("npm");
    // A rename leaves it; another program replaces it; no name takes it away.
    await update({ name: "build" });
    expect(d.list.get("build")).toBeUndefined();
    expect(d.list.get("shell")).toMatchObject({ name: "build", work: "npm" });
    await update({ work: "node" });
    expect(d.list.get("shell")?.work).toBe("node");
    await update({ work: "" });
    expect(d.list.get("shell")).not.toHaveProperty("work");
    // It works no more: the name goes with the work, whatever was said with it.
    await update({ work: "vim" });
    await update({ modified: false });
    expect(d.list.get("shell")).not.toHaveProperty("work");
    await update({ modified: false, work: "vim" });
    expect(d.list.get("shell")).not.toHaveProperty("work");
  });

  it("is one line of a name, without what cannot be read, and not overlong", async () => {
    const d = await desk([]);
    d.add("shell", TERMINAL, true);
    const named = async (work: unknown) => {
      await d.hub.commands.run("desk.buffers.update", { id: "shell", work });
      return d.list.get("shell")?.work;
    };
    expect(await named("  npm\nrun\tdev\u0007 ")).toBe("npm run dev");
    expect(await named("한글 프로그램")).toBe("한글 프로그램");
    expect(await named("x".repeat(500))).toBe("x".repeat(80));
    // Eighty characters as a person counts them: an emoji is not cut in half.
    expect(await named("😀".repeat(200))).toBe("😀".repeat(80));
    // What is no text is no name, and changes nothing.
    await named("node");
    for (const odd of [undefined, null, 7, {}, ["npm"]]) expect(await named(odd)).toBe("node");
  });

  it("is its own app's to say", async () => {
    const d = await desk([]);
    d.add("shell", TERMINAL, true);
    await expect(
      d.hub.commands.run("desk.buffers.update", { id: "shell", work: "npm" }, NOTES),
    ).rejects.toThrow(/no buffer shell of test\.notes/);
    expect(d.list.get("shell")).not.toHaveProperty("work");
  });
});

describe("the question about a program, where it is still asked in the talk line", () => {
  it("names the program its terminal told, and keeps it with the answer in front", async () => {
    const d = await desk(["cancel", undefined]);
    d.add("shell", TERMINAL, true, { work: "npm" });
    await expect(d.list.mayGo("close", { apps: [TERMINAL] })).resolves.toBe(false);
    expect(d.asked[0]?.title).toBe("npm is running in terminal session shell");
    expect(labels(d.asked[0])).toEqual(["Keep it open", "End the program and close"]);
    // The desk as it quits: staying is in front too, and a question closed unanswered stays.
    await expect(d.list.mayGo("quit")).resolves.toBe(false);
    expect(labels(d.asked[1])).toEqual(["Don't quit", "End the program and quit"]);
  });
});

describe("programs the person already said end", () => {
  it("are not asked about again; what could be saved still is", async () => {
    const d = await desk(["cancel", "save"]);
    d.add("shell", TERMINAL, true, { work: "npm" });
    d.add("other", TERMINAL, true);
    await expect(d.list.mayGo("close", { apps: [TERMINAL], programs: "end" })).resolves.toBe(true);
    expect(d.asked).toEqual([]);
    // An unsaved file in the same window is asked about, and kept when the person keeps it.
    d.add("a.md", TERMINAL, true, { app: NOTES, instance: TERMINAL });
    await expect(d.list.mayGo("close", { apps: [TERMINAL], programs: "end" })).resolves.toBe(false);
    expect(d.asked.map((a) => a.title)).toEqual(["a.md has unsaved changes"]);
    await expect(d.list.mayGo("close", { apps: [TERMINAL], programs: "end" })).resolves.toBe(true);
    expect(d.saved).toEqual(["a.md"]);
  });

  it("without that word they are asked about, each one", async () => {
    const d = await desk(["discard", "discard"]);
    d.add("shell", TERMINAL, true);
    d.add("other", TERMINAL, true);
    await expect(d.list.mayGo("close", { apps: [TERMINAL] })).resolves.toBe(true);
    expect(d.asked).toHaveLength(2);
  });
});

describe("the person's own close of a session that runs a program", () => {
  it("is the terminal's to ask about over its pane: shown first, and the talk line asks nothing", async () => {
    const d = await desk([], { terminal: true });
    d.add("notes", NOTES, false);
    d.add("shell", TERMINAL, true, { work: "npm" });
    d.list.touch("notes");
    await expect(d.hub.commands.run("desk.buffers.close", { id: "shell" })).resolves.toBe(false);
    expect(d.asked).toEqual([]);
    expect(d.closes).toEqual([{ force: true }]);
    // It was not the buffer in use: the terminal shows it before it is asked about.
    expect(d.request).toHaveBeenCalledWith(TERMINAL, "desk.buffers.show", { buffer: "shell" });
    expect(d.list.get("shell")).toBeDefined();
  });

  it("Mod+W on the session in use hands it over without showing it again", async () => {
    const d = await desk([], { terminal: true });
    d.add("shell", TERMINAL, true);
    d.list.touch("shell");
    await expect(d.hub.commands.run("desk.buffers.close")).resolves.toBe(false);
    expect(d.closes).toEqual([{ force: true }]);
    expect(d.request).not.toHaveBeenCalledWith(TERMINAL, "desk.buffers.show", expect.anything());
  });

  it("a session at its prompt closes at once, and the terminal is not asked", async () => {
    const d = await desk([], { terminal: true });
    d.add("shell", TERMINAL, false);
    await expect(d.hub.commands.run("desk.buffers.close", { id: "shell" })).resolves.toBe(true);
    expect(d.closes).toEqual([]);
    expect(d.list.get("shell")).toBeUndefined();
  });

  it("the terminal closing its own session has decided, and is not handed it back", async () => {
    const d = await desk([], { terminal: true });
    d.add("shell", TERMINAL, true);
    await expect(d.hub.commands.run("desk.buffers.close", { id: "shell" }, TERMINAL)).resolves.toBe(
      true,
    );
    expect(d.closes).toEqual([]);
    expect(d.asked).toEqual([]);
  });

  it("an agent's close is asked about in the talk line, where its work is said", async () => {
    const d = await desk(["cancel", "discard"], { terminal: true });
    d.add("shell", TERMINAL, true, { work: "npm" });
    expect(await invokeAsEris(d.core.client, "desk.buffers.close", { id: "shell" })).toBe(false);
    expect(d.closes).toEqual([]);
    expect(d.asked.map((a) => a.title)).toEqual(["npm is running in terminal session shell"]);
    expect(await invokeAsEris(d.core.client, "desk.buffers.close", { id: "shell" })).toBe(true);
    expect(d.list.get("shell")).toBeUndefined();
  });

  it("a desk whose terminal has no such command asks as before", async () => {
    const d = await desk(["cancel"]);
    d.add("shell", TERMINAL, true);
    await expect(d.hub.commands.run("desk.buffers.close", { id: "shell" })).resolves.toBe(false);
    expect(d.asked).toHaveLength(1);
  });

  it("a terminal that fails to answer keeps the session, and the close does not throw", async () => {
    const d = await desk([]);
    d.hub.commands.define("endue.terminal.close", {
      title: "Close terminal",
      // The desk's own here, so that it is registered: in the app it is the terminal's.
      owner: "desk",
      run: () => {
        throw new Error("the page is asleep");
      },
    });
    await d.hub.commands.settled();
    d.add("shell", TERMINAL, true);
    await expect(d.hub.commands.run("desk.buffers.close", { id: "shell" })).resolves.toBe(false);
    expect(d.list.get("shell")).toBeDefined();
  });
});
