import type { AppManifest } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { browserCore } from "../bridge/core";
import { PolicyHub } from "../hub";
import { invokeAsEris } from "./agent-tool-test";
import { installBuffers } from "./buffers";
import type { DeskContext } from "./context";
import { installFiles } from "./files";
import { type FileFilter, filterFor } from "./files-open";

async function desk(pickFile?: (filter?: FileFilter) => Promise<string | null>) {
  const manifests: AppManifest[] = [
    { id: "desk.files", kind: "policy", version: "0.1.0" },
    { id: "desk.buffers", kind: "policy", version: "0.1.0" },
    {
      id: "test.notes",
      kind: "ui",
      version: "0.1.0",
      entry: "ui/index.html",
      contributes: { files: [{ pattern: "*.md", app: "test.notes" }] },
    },
    {
      id: "endue.calendar",
      kind: "ui",
      version: "0.1.0",
      entry: "ui/index.html",
      contributes: { files: [{ pattern: "*.ics", app: "endue.calendar" }] },
    },
    {
      id: "endue.sheets",
      kind: "ui",
      version: "0.1.0",
      entry: "ui/index.html",
      contributes: { files: [{ pattern: "*.csv", app: "endue.sheets" }] },
    },
  ];
  const core = browserCore({ manifests });
  const hub = new PolicyHub(core.client);
  const request = vi.fn(async (_app: string, _command: string, _args?: unknown) => null);
  const launch = vi.fn(async (_app: string) => {});
  const ctx = {
    hub,
    bridge: core.client,
    surfaces: { show: vi.fn() },
    request,
    mounted: () => true,
    launch,
    whenReady: async () => {},
    unmount: vi.fn(),
  } as unknown as DeskContext;
  const buffers = installBuffers(ctx, { focus: vi.fn() });
  const notify = vi.fn();
  const files = installFiles(ctx, buffers, notify, pickFile);
  const palette = vi.fn(async () => "/from/palette.md");
  hub.commands.define("desk.palette.pick", { title: "Pick", owner: "desk", run: palette });
  const viewers = new Set(["endue.calendar", "endue.sheets"]);
  hub.apply(core.apps.map((p) => (viewers.has(p.id) ? { ...p, builtIn: true } : p)));
  await hub.commands.settled();
  return {
    core,
    hub,
    run: (args?: unknown) => hub.commands.run("desk.files.open", args),
    palette,
    request,
    launch,
    buffers,
    files,
    notify,
  };
}

describe("the host's native picker", () => {
  it("uses the picker for Open a file and visits the selected file through its opener", async () => {
    const picker = vi.fn(async () => "/chosen/notes.md");
    const d = await desk(picker);
    expect(await d.run()).toBe("file:/chosen/notes.md");
    expect(picker).toHaveBeenCalledOnce();
    expect(d.palette).not.toHaveBeenCalled();
    expect(d.launch).toHaveBeenCalledExactlyOnceWith("test.notes");
    expect(d.request).toHaveBeenCalledWith("test.notes", "desk.files.visit", {
      buffer: "file:/chosen/notes.md",
      path: "/chosen/notes.md",
    });
    expect(d.files.recent()).toEqual([{ path: "/chosen/notes.md", app: "test.notes" }]);
  });

  it("cancelling is silent and never falls back to the path palette", async () => {
    const d = await desk(async () => null);
    expect(await d.run()).toBeNull();
    expect(d.palette).not.toHaveBeenCalled();
    expect(d.request).not.toHaveBeenCalled();
    expect(d.notify).not.toHaveBeenCalled();
    expect(d.buffers.buffers.list()).toEqual([]);
  });

  it("explicit paths bypass the picker and reopening reuses the existing buffer", async () => {
    const picker = vi.fn(async () => null);
    const d = await desk(picker);
    await d.run({ path: "/chosen/notes.md" });
    await d.run({ path: "/chosen/notes.md" });
    expect(picker).not.toHaveBeenCalled();
    expect(d.buffers.buffers.list()).toHaveLength(1);
    expect(d.request.mock.calls.filter((call) => call[1] === "desk.files.visit")).toHaveLength(1);
  });

  it("offers an app that asks for the picker the files it opens, and the desk every file", async () => {
    const picker = vi.fn(async (_filter?: FileFilter) => null);
    const d = await desk(picker);
    await d.run();
    expect(picker).toHaveBeenLastCalledWith(undefined);
    const scope = { permission: "cmd:invoke" as const, ids: ["desk.files.open"] };
    await d.core.client.call(
      "cmd.invoke",
      { id: "desk.files.open", scope },
      { caller: "endue.sheets" },
    );
    await vi.waitFor(() =>
      expect(picker).toHaveBeenLastCalledWith({ name: "endue.sheets", extensions: ["csv"] }),
    );
  });

  it("retains the path palette for a host with no native picker", async () => {
    const d = await desk();
    expect(await d.run()).toBe("file:/from/palette.md");
    expect(d.palette).toHaveBeenCalledOnce();
  });
});

describe("the files an app opens, for the picker", () => {
  const app = { id: "test.data", manifest: { name: "Data" } };
  const filter = (...patterns: string[]) =>
    filterFor(
      patterns.map((pattern) => ({ pattern, app: app.id, owner: app.id })),
      app,
    );

  it("are the endings of its rules, each once", () => {
    expect(filter("*.json", "*.warc.gz", "*.gz")).toEqual({
      name: "Data",
      extensions: ["json", "gz"],
    });
  });

  it("are any file when a rule names more than an ending, or it has none", () => {
    expect(filter("*.json", ".env")).toBeUndefined();
    expect(filter("*.json", ".env.*")).toBeUndefined();
    expect(filter("*.json", "notes/*.md")).toBeUndefined();
    expect(filter()).toBeUndefined();
    expect(filterFor([{ pattern: "*.md", app: "x", owner: "x" }], undefined)).toBeUndefined();
  });
});

it("returns recent file names without a picker and saves a named buffer", async () => {
  const d = await desk();
  const buffer = await d.run({ path: "/fixture/notes.md" });
  expect(typeof buffer).toBe("string");
  const recent = await invokeAsEris(d.core.client, "desk.files.recent");
  expect(recent).toEqual([{ path: "/fixture/notes.md", app: "test.notes" }]);
  expect(d.palette).not.toHaveBeenCalled();
  await expect(invokeAsEris(d.core.client, "desk.files.save")).rejects.toThrow(/buffer/i);
  expect(await invokeAsEris(d.core.client, "desk.files.save", { buffer })).toBe(buffer);
  expect(d.request).toHaveBeenCalledWith("test.notes", "desk.files.save", {
    buffer,
    path: "/fixture/notes.md",
  });
});

it("sends agent Calendar saves to the reviewed Calendar command and keeps the person's Save", async () => {
  const d = await desk();
  const path = "/fixture/team.ics";
  const buffer = await d.run({ path });
  await expect(invokeAsEris(d.core.client, "desk.files.save", { buffer })).rejects.toThrow(
    /endue\.calendar\.save/,
  );
  expect(d.request).not.toHaveBeenCalledWith(
    "endue.calendar",
    "desk.files.save",
    expect.anything(),
  );
  await expect(d.hub.commands.run("desk.files.save", { buffer })).resolves.toBe(buffer);
  expect(d.request).toHaveBeenCalledWith("endue.calendar", "desk.files.save", { buffer, path });
});

it("uses the named Sheets command for agent saves and keeps the person's Save", async () => {
  const d = await desk();
  const path = "/fixture/sheet.csv";
  const buffer = await d.run({ path });
  await expect(invokeAsEris(d.core.client, "desk.files.save", { buffer })).rejects.toThrow(
    /endue\.sheets\.save/,
  );
  expect(d.request).not.toHaveBeenCalledWith("endue.sheets", "desk.files.save", expect.anything());
  await expect(d.hub.commands.run("desk.files.save", { buffer })).resolves.toBe(buffer);
  expect(d.request).toHaveBeenCalledWith("endue.sheets", "desk.files.save", { buffer, path });
});
