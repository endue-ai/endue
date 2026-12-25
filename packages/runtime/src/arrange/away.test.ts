// desk.windows.put-away (issue 280) on the bridge stub's core over desk-wm as WebAssembly: the
// window in use, or the one named, goes into the drawer under the title its title bar shows and
// comes back from there; a window that is not on the desktop in front is refused with the desk's
// words. The title bar draws no tool for it (`surface/title-bar.ts`): this command, which the window
// menu's Put in drawer runs, is the way.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BridgeClient, browserStub, stubCommands } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { Buffers } from "../buffers";
import { Commands } from "../commands";
import type { DesktopId, SurfacePlacement } from "../modes/types";
import { edit, raise, windowsOf } from "../shell/actions";
import type { ShellCtx } from "../shell/context";
import { type CopyKey, t } from "../shell/copy";
import { Store, sampleState } from "../shell/state";
import { closeWindow } from "../shell/windows";
import { testWindowManager } from "../wm/testing";
import type { Edit } from "../wm/types";
import { takeDesk } from "../wm/view";
import { defineAwayCommand, END_AWAY, PUT_AWAY } from "./away";

const epoch = Date.parse("2026-11-15T09:00:00.000Z");

const at = (id: string, x: number, more: Partial<SurfacePlacement> = {}): SurfacePlacement => ({
  id,
  app: `endue.${id}`,
  x,
  y: 200,
  w: 400,
  h: 300,
  pinned: false,
  ...more,
});
const place = (desktop: DesktopId, placement: SurfacePlacement): Edit => ({
  op: "place",
  desktop,
  placement,
});

async function desk() {
  const registry = stubCommands((event) => stub.emit(event));
  const stub = browserStub({ ...registry.handlers });
  const commands = new Commands(new BridgeClient(stub));
  const store = new Store({ ...sampleState("en", epoch), drawer: [] });
  const wm = testWindowManager();
  wm.connect((published) => takeDesk(store, published));
  const split = {
    kind: "split" as const,
    id: "s1",
    dir: "row" as const,
    ratio: 0.5,
    a: { kind: "view" as const, id: "p1", view: "notes" },
    b: { kind: "view" as const, id: "p2", view: "calendar" },
  };
  const buffers = new Buffers();
  const unmount = vi.fn((id: string) => void wm.edit([{ op: "release", id }]));
  const ctx = {
    store,
    wm,
    runtime: {
      commands,
      shortcuts: { focused: null },
      uncover() {},
      buffers,
      apps: { unmount },
      notify: (input: unknown) => input,
    },
    wall: () => epoch + 1000,
    tr: (key: CopyKey, vars?: Record<string, string | number>) => t("en", key, vars),
  } as unknown as ShellCtx;
  await edit(ctx, { op: "adopt", id: "endue.mail", title: "Mail" });
  await wm.edit([
    place("1", at("endue.mail", 300, { app: "endue.mail" })),
    place("1", at("window-1", 800, { panes: split })),
    place("2", at("tomorrow", 700)),
    { op: "focus", window: "endue.mail" },
  ]);
  defineAwayCommand(ctx);
  await commands.settled();
  return { store, commands, ctx, buffers, unmount, wm };
}

const here = (store: Store) => windowsOf(store.get()).map((p) => p.id);
const away = (store: Store) => store.get().drawer.map((d) => [d.id, d.name, d.kind]);

describe("desk.windows.put-away", () => {
  it("puts the window in use in the drawer under its title, and the drawer brings it back", async () => {
    const { commands, store, ctx } = await desk();
    expect(await commands.run(PUT_AWAY, {})).toEqual({ window: "endue.mail", name: "Mail" });
    expect(here(store)).not.toContain("endue.mail");
    expect(away(store)).toEqual([["surface-endue.mail", "Mail", "surface"]]);
    expect(store.get().drawer[0]?.at).toBe(epoch + 1000);
    await raise(ctx, "surface-endue.mail");
    expect(here(store)).toContain("endue.mail");
    expect(away(store)).toEqual([]);
  });

  it("puts a named window away with its tabs, under the title of its first tab", async () => {
    const { commands, store } = await desk();
    expect(await commands.run(PUT_AWAY, { window: "window-1" })).toEqual({
      window: "window-1",
      name: "Notes",
    });
    expect(here(store)).toEqual(["endue.mail"]);
    const [item] = store.get().drawer;
    // Saved split inside, before tabs: its panes are its tabs.
    expect(item?.placement?.tabs?.map((t) => t.view)).toEqual(["notes", "calendar"]);
  });

  it("refuses a window that is not on the desktop in front, and has nothing to put away on an empty one", async () => {
    const { commands, store } = await desk();
    await expect(commands.run(PUT_AWAY, { window: "tomorrow" })).rejects.toThrow(
      /not on this desktop/,
    );
    await expect(commands.run(PUT_AWAY, { window: "nowhere" })).rejects.toThrow(
      /not on this desktop/,
    );
    await commands.run(PUT_AWAY, {});
    await commands.run(PUT_AWAY, { window: "window-1" });
    // Nothing left on the desktop in front: there is no window to put away.
    expect(here(store)).toEqual([]);
    await expect(commands.run(PUT_AWAY, {})).rejects.toThrow(/not on this desktop|say which/);
    expect(away(store).map(([id]) => id)).toEqual(["surface-window-1", "surface-endue.mail"]);
  });

  it("is the way: a window's title bar draws no tool that puts it away", () => {
    // Its three tools (#298): Put in drawer is a row of the window menu, which runs this command.
    const bar = readFileSync(join(import.meta.dirname, "../surface/title-bar.ts"), "utf8");
    const tools = bar.slice(bar.indexOf('class: "surface-tools"'));
    expect(tools).toContain("surface-tools");
    expect(tools).not.toMatch(/stash|"drawer"|PUT_AWAY|put-away/);
  });
});

describe("desk.windows.end-away (ADR 1005)", () => {
  const TERMINAL = "endue.terminal";
  /** A desk whose terminal runs a program, closed: it is in the drawer. */
  async function closed() {
    const d = await desk();
    await edit(d.ctx, { op: "adopt", id: TERMINAL, title: "Terminal" });
    await d.wm.edit([place("1", at(TERMINAL, 500, { app: TERMINAL }))]);
    d.buffers.add({
      id: `${TERMINAL}:1`,
      name: "zsh",
      app: TERMINAL,
      modified: true,
      work: "npm",
      surface: false,
    });
    await closeWindow(d.ctx, TERMINAL);
    expect(away(d.store)).toEqual([["surface-endue.terminal", "Terminal", "surface"]]);
    return d;
  }

  it("ends the window named, from the drawer, and says it closed", async () => {
    const d = await closed();
    expect(await d.commands.run(END_AWAY, { window: TERMINAL })).toEqual({
      window: TERMINAL,
      closed: true,
    });
    expect(away(d.store)).toEqual([]);
    expect(here(d.store)).not.toContain(TERMINAL);
    expect(d.unmount).toHaveBeenCalledWith(TERMINAL);
    // Pressed again on a notice that outlived it: there is no such window in the drawer.
    await expect(d.commands.run(END_AWAY, { window: TERMINAL })).rejects.toThrow(
      /not in the drawer/,
    );
  });

  it("from the palette, with no window named, ends the last that went there with a program", async () => {
    const d = await closed();
    await d.commands.run(PUT_AWAY, { window: "endue.mail" });
    expect(away(d.store).map(([id]) => id)).toEqual([
      "surface-endue.mail",
      "surface-endue.terminal",
    ]);
    expect(await d.commands.run(END_AWAY, undefined, "desk.palette")).toEqual({
      window: TERMINAL,
      closed: true,
    });
    // Mail ran no program: it is still put away, and nothing is left to end.
    expect(away(d.store).map(([id]) => id)).toEqual(["surface-endue.mail"]);
    await expect(d.commands.run(END_AWAY, {})).rejects.toThrow(
      "No window in the drawer runs a program",
    );
  });

  it("keeps the window when the person keeps what is unsaved in it", async () => {
    const d = await closed();
    d.buffers.guard(async () => false);
    expect(await d.commands.run(END_AWAY, { window: TERMINAL })).toEqual({
      window: TERMINAL,
      closed: false,
    });
    expect(away(d.store).map(([id]) => id)).toEqual(["surface-endue.terminal"]);
    expect(d.unmount).not.toHaveBeenCalled();
  });

  it("is the person's own: an agent and an app are refused, and nothing ends", async () => {
    const d = await closed();
    for (const caller of ["agent:eris", "agent:codex", "endue.mail", TERMINAL]) {
      await expect(d.commands.run(END_AWAY, { window: TERMINAL }, caller)).rejects.toThrow(
        /may not end a window's programs/,
      );
    }
    expect(away(d.store).map(([id]) => id)).toEqual(["surface-endue.terminal"]);
    expect(d.unmount).not.toHaveBeenCalled();
  });

  it("refuses a window that is in the drawer with no name given as one, in the desk's words", async () => {
    const d = await desk();
    await expect(d.commands.run(END_AWAY, { window: "nowhere" })).rejects.toThrow(
      /not in the drawer/,
    );
    await expect(d.commands.run(END_AWAY, { window: 7 })).rejects.toThrow(
      "No window in the drawer runs a program",
    );
  });
});
