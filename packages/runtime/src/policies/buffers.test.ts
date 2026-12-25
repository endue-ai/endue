// desk.buffers asks about unsaved changes wherever buffers go (#160, #162, #163): closing one
// (Mod+W), closing the window that shows it (the list's guard, `shell/windows.ts`) and quitting the
// desk (`desktop/desk/src/quit.ts`) ask the same question, one buffer at a time.
import type { AppManifest, Language } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { browserCore } from "../bridge/core";
import type { Buffer } from "../buffers";
import { PolicyHub } from "../hub";
import { invokeAsEris } from "./agent-tool-test";
import { installBuffers } from "./buffers";
import type { DeskContext } from "./context";

const NOTES = "test.notes";
const SHEETS = "test.sheets";

interface Asked {
  title: string;
  items: Array<{ id: string; label: string }>;
}

/** desk.buffers with a palette whose picks answer `answers` in turn, and a save that records. */
async function desk(
  answers: Array<string | undefined>,
  options: { palette?: boolean; language?: () => Language } = {},
) {
  const manifests: AppManifest[] = [{ id: "desk.buffers", kind: "policy", version: "0.1.0" }];
  const core = browserCore({ manifests });
  const hub = new PolicyHub(core.client);
  const request = vi.fn(async (_app: string, _command: string, _args?: unknown) => null);
  // The apps whose window is out of sight (in the drawer, on another desktop).
  const away = new Set<string>();
  const ctx = {
    hub,
    bridge: core.client,
    surfaces: { show: vi.fn() },
    request,
    mounted: () => true,
    launch: async () => {},
    whenReady: async () => {},
    unmount: vi.fn(),
    language: options.language,
  } as unknown as DeskContext;
  const focus = vi.fn();
  const policy = installBuffers(ctx, { focus, inSight: (app) => !away.has(app) });
  const asked: Asked[] = [];
  if (options.palette !== false) {
    hub.commands.define("desk.palette.pick", {
      title: "Pick",
      owner: "desk",
      run: (args) => {
        asked.push(args as Asked);
        return answers.shift();
      },
    });
  }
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
  hub.apply(core.apps);
  await hub.commands.settled();
  const add = (id: string, app: string, modified: boolean, surface = false): Buffer =>
    policy.buffers.add({ id, name: id, app, modified, surface });
  return { core, hub, ctx, policy, list: policy.buffers, request, asked, saved, add, away, focus };
}

const labels = (asked: Asked | undefined) => asked?.items.map((item) => item.label);

describe("closing the window that shows a buffer with unsaved changes", () => {
  it("asks what Mod+W asks, and Keep it open keeps the window", async () => {
    const d = await desk(["cancel"]);
    d.add("a.md", NOTES, true);
    await expect(d.list.mayGo("close", { apps: [NOTES] })).resolves.toBe(false);
    expect(d.asked).toHaveLength(1);
    expect(d.asked[0]?.title).toBe("a.md has unsaved changes");
    expect(labels(d.asked[0])).toEqual([
      "Save, then close",
      "Close without saving",
      "Keep it open",
    ]);
    expect(d.list.get("a.md")?.modified).toBe(true);
  });

  it("saves first when the person says so, and lets it go without saving when they say that", async () => {
    const d = await desk(["save", "discard"]);
    d.add("a.md", NOTES, true);
    await expect(d.list.mayGo("close", { apps: [NOTES] })).resolves.toBe(true);
    expect(d.saved).toEqual(["a.md"]);
    d.list.update("a.md", { modified: true });
    await expect(d.list.mayGo("close", { apps: [NOTES] })).resolves.toBe(true);
    expect(d.saved).toEqual(["a.md"]);
  });

  it("asks nothing about other apps' buffers, saved buffers, or with the setting off", async () => {
    const d = await desk([]);
    d.add("a.md", NOTES, false);
    d.add("b.csv", SHEETS, true);
    await expect(d.list.mayGo("close", { apps: [NOTES] })).resolves.toBe(true);
    d.hub.settings.set("desk.buffers.confirm-unsaved", false);
    await expect(d.list.mayGo("close", { apps: [SHEETS] })).resolves.toBe(true);
    expect(d.asked).toEqual([]);
  });

  it("keeps the buffers when the desk cannot ask (no palette)", async () => {
    const d = await desk([], { palette: false });
    d.add("a.md", NOTES, true);
    await expect(d.list.mayGo("close", { apps: [NOTES] })).resolves.toBe(false);
  });

  it("reviews a running Terminal session even with the unsaved file setting off", async () => {
    const d = await desk(["cancel", "discard"]);
    d.hub.settings.set("desk.buffers.confirm-unsaved", false);
    d.add("shell", "endue.terminal", true);
    await expect(d.hub.commands.run("desk.buffers.close", { id: "shell" })).resolves.toBe(false);
    expect(d.list.get("shell")).toBeDefined();
    expect(d.asked[0]?.title).toMatch(/terminal session.*running/i);
    // The answer in front keeps it: an Enter meant for something else never ends a program.
    expect(labels(d.asked[0])).toEqual(["Keep it open", "End the program and close"]);
    await expect(d.hub.commands.run("desk.buffers.close", { id: "shell" })).resolves.toBe(true);
    expect(d.list.get("shell")).toBeUndefined();
    expect(d.saved).toEqual([]);
  });
});

describe("the language of the question", () => {
  it("is the desk's at the time it asks, for a file and for a running program", async () => {
    let language: Language = "ko";
    const d = await desk(["cancel", "cancel", "cancel", "cancel"], { language: () => language });
    d.add("a.md", NOTES, true);
    d.add("shell", "endue.terminal", true);
    await expect(d.list.mayGo("close", { apps: [NOTES] })).resolves.toBe(false);
    await expect(d.list.mayGo("quit", { apps: [NOTES] })).resolves.toBe(false);
    await expect(d.list.mayGo("close", { apps: ["endue.terminal"] })).resolves.toBe(false);
    language = "de";
    await expect(d.list.mayGo("close", { apps: [NOTES] })).resolves.toBe(false);
    const unsaved = "“a.md”에 저장하지 않은 변경 사항이 있습니다";
    expect(d.asked.map((a) => [a.title, ...(labels(a) ?? [])])).toEqual([
      [unsaved, "저장하고 닫기", "저장하지 않고 닫기", "열어 두기"],
      [unsaved, "저장하고 종료", "저장하지 않고 종료", "종료하지 않기"],
      ["터미널 세션 “shell”에서 프로그램이 실행 중입니다", "열어 두기", "프로그램을 끝내고 닫기"],
      [
        "„a.md“ hat ungespeicherte Änderungen",
        "Speichern, dann schließen",
        "Ohne Speichern schließen",
        "Offen lassen",
      ],
    ]);
  });
});

describe("quitting the desk with unsaved changes", () => {
  it("asks about each modified buffer in the quit's words, showing each one first", async () => {
    const d = await desk(["discard", "cancel"]);
    d.add("a.md", NOTES, true);
    d.add("b.csv", SHEETS, true);
    d.list.touch("b.csv");
    const asking = vi.fn();
    await expect(d.list.mayGo("quit", { asking })).resolves.toBe(false);
    expect(asking).toHaveBeenCalled();
    expect(d.asked.map((a) => a.title)).toEqual([
      "b.csv has unsaved changes",
      "a.md has unsaved changes",
    ]);
    expect(labels(d.asked[0])).toEqual(["Save, then quit", "Quit without saving", "Don't quit"]);
    // b.csv was in use; a.md was shown before the desk asked about it.
    expect(d.request).toHaveBeenCalledWith(NOTES, "desk.buffers.show", { buffer: "a.md" });
    expect(d.request).not.toHaveBeenCalledWith(SHEETS, "desk.buffers.show", expect.anything());
  });

  it("goes on at once with nothing unsaved, and when the desk cannot ask", async () => {
    const d = await desk([], { palette: false });
    const asking = vi.fn();
    d.add("a.md", NOTES, false);
    await expect(d.list.mayGo("quit", { asking })).resolves.toBe(true);
    d.list.update("a.md", { modified: true });
    await expect(d.list.mayGo("quit", { asking })).resolves.toBe(true);
    expect(asking).not.toHaveBeenCalled();
  });
});

describe("closing an app's own surface", () => {
  it("asks about the app's buffers that go with it", async () => {
    const d = await desk(["cancel"]);
    d.add(`surface:${NOTES}`, NOTES, false, true);
    d.add("a.md", NOTES, true);
    d.list.touch(`surface:${NOTES}`);
    // Named by its id: Mod+W with no id closes the file the surface shows (buffers-ring.test.ts).
    const close = d.hub.commands.run("desk.buffers.close", { id: `surface:${NOTES}` });
    await expect(close).resolves.toBe(false);
    expect(d.asked[0]?.title).toBe("a.md has unsaved changes");
    expect(d.ctx.unmount).not.toHaveBeenCalled();
  });
});

describe("after a close, the buffer used before it shows", () => {
  const STATUS = "test.status";
  const MAIL = "test.mail";
  const TERMINAL = "test.terminal";

  it("the last one used that is in sight: a window put in the drawer stays there (issue 163, finding 6)", async () => {
    const d = await desk([]);
    for (const app of [TERMINAL, STATUS, MAIL]) d.add(`surface:${app}`, app, false, true);
    // The Terminal, then Status were used; Status went to the drawer; Mail is in use.
    d.list.touch(`surface:${TERMINAL}`);
    d.list.touch(`surface:${STATUS}`);
    d.away.add(STATUS);
    d.list.touch(`surface:${MAIL}`);
    await expect(d.hub.commands.run("desk.buffers.close")).resolves.toBe(true);
    expect(d.ctx.unmount).toHaveBeenCalledWith(MAIL);
    expect(d.focus).toHaveBeenCalledTimes(1);
    expect(d.focus).toHaveBeenCalledWith(TERMINAL);
    expect(d.list.current()?.id).toBe(`surface:${TERMINAL}`);
  });

  it("a shell pane's buffer is in sight while it is a buffer, and nothing shows when none is", async () => {
    const d = await desk([]);
    for (const id of ["window-1/p2", STATUS, MAIL]) {
      d.add(`surface:${id}`, id, false, true);
      d.list.touch(`surface:${id}`);
    }
    d.away.add(STATUS);
    await d.hub.commands.run("desk.buffers.close");
    expect(d.focus).toHaveBeenLastCalledWith("window-1/p2");
    await d.hub.commands.run("desk.buffers.close");
    expect(d.focus).toHaveBeenCalledTimes(1);
  });
});

it("Eris can switch and close explicit buffers, asking even when the person's shortcut is unguarded", async () => {
  const d = await desk(["cancel", "save"]);
  const { client } = d.core;
  d.add("a.md", NOTES, false);
  d.add("b.md", NOTES, true);
  d.hub.settings.set("desk.buffers.confirm-unsaved", false);
  expect(await invokeAsEris(client, "desk.buffers.switch", { id: "b.md" })).toBe("b.md");
  expect(await invokeAsEris(client, "desk.buffers.close", { id: "b.md" })).toBe(false);
  expect(d.list.get("b.md")?.modified).toBe(true);
  expect(await invokeAsEris(client, "desk.buffers.close", { id: "b.md" })).toBe(true);
  expect(d.asked.map((a) => a.title)).toEqual([
    "b.md has unsaved changes",
    "b.md has unsaved changes",
  ]);
  expect(d.saved).toEqual(["b.md"]);
  expect(d.list.get("b.md")).toBeUndefined();
  expect(d.list.get("a.md")).toBeDefined();
});
