// desk.windows.close-all (ADR 0999): the windows of the desktop in front close in one act, those it is
// told to leave stay, and one with unsaved changes is asked about once the others are gone.
import { describe, expect, it } from "vitest";
import { type Buffer, Buffers } from "../buffers";
import { windowsOf } from "../shell/actions";
import { CLOSE_ALL, defineCloseAll } from "./close-all";
import { at, windowDesk } from "./control-fixtures";
import { defineOutCommands, POP_OUT } from "./out";

/** The desk of the window commands' tests; the person keeps the unsaved changes of the apps in `keeps`. */
async function desk(keeps: string[] = []) {
  const buffers = new Buffers();
  const asked: { apps: string[]; open: string[] }[] = [];
  const d = await windowDesk();
  const here = (desktop?: string) => windowsOf(d.store.get(), desktop).map((p) => p.id);
  buffers.guard(async ({ buffers: going }) => {
    const apps = going.filter((b) => b.modified).map((b) => b.app);
    if (apps.length) asked.push({ apps, open: here() });
    return !apps.some((app) => keeps.includes(app));
  });
  Object.assign(d.ctx.runtime, { buffers, apps: { unmount() {}, keep: async () => {} } });
  defineCloseAll(d.ctx);
  defineOutCommands(d.ctx);
  await d.commands.settled();
  const holds = (app: string, modified: boolean) =>
    buffers.add({ id: `${app} file`, name: "a.md", app, modified, surface: false } as Buffer);
  return { ...d, here, asked, holds };
}

/** Put a window of `app` on the desktop in front, under the app's id. */
const show = (d: Awaited<ReturnType<typeof desk>>, app: string) =>
  d.wm.edit([{ op: "place", desktop: "1", placement: at(app, 40, 40, { app }) }]);

describe("desk.windows.close-all", () => {
  it("closes the windows of the desktop in front and leaves the other desktops and the drawer", async () => {
    const d = await desk();
    expect(d.here().sort()).toEqual(["calendar", "notes", "reference"]);
    await d.wm.edit([{ op: "put-away", id: "reference", name: "Reference", now: 0 }]);
    expect(await d.commands.run(CLOSE_ALL)).toEqual({ closed: 2, kept: [] });
    expect(d.here()).toEqual([]);
    expect(d.here("2")).toEqual(["tomorrow"]);
    expect(d.store.get().drawer.map((item) => item.placement?.id)).toEqual(["reference"]);
    // There is nothing left to close, and it says so.
    await expect(d.commands.run(CLOSE_ALL)).rejects.toThrow(/No window on this desktop to close/);
  });

  it("leaves the windows it is told to", async () => {
    const d = await desk();
    expect(await d.commands.run(CLOSE_ALL, { except: ["notes"] })).toEqual({ closed: 2, kept: [] });
    expect(d.here()).toEqual(["notes"]);
    await expect(d.commands.run(CLOSE_ALL, { except: ["notes"] })).rejects.toThrow(/to close/);
    // One that is not here closes nothing: it may be a slip for one that is.
    await show(d, "endue.mail");
    for (const except of [["note"], ["tomorrow"], "notes"]) {
      await expect(d.commands.run(CLOSE_ALL, { except })).rejects.toThrow();
    }
    expect(d.here().sort()).toEqual(["endue.mail", "notes"]);
  });

  it("asks about unsaved changes once the other windows are closed, and keeps what the person keeps", async () => {
    const d = await desk(["endue.mail"]);
    await show(d, "endue.mail");
    await show(d, "endue.sheets");
    d.holds("endue.mail", true);
    d.holds("endue.sheets", true);
    d.holds("endue.notes", false);
    expect(await d.commands.run(CLOSE_ALL)).toEqual({ closed: 4, kept: ["endue.mail"] });
    expect(d.here()).toEqual(["endue.mail"]);
    expect(d.asked.map(({ apps }) => apps).sort()).toEqual([["endue.mail"], ["endue.sheets"]]);
    // Nothing that asks held up a window that does not.
    expect(d.asked[0]?.open.sort()).toEqual(["endue.mail", "endue.sheets"]);
  });

  it("a window whose terminal runs a program goes into the drawer with it, and is no closed one (ADR 1005)", async () => {
    const d = await desk(["endue.mail"]);
    const notices: unknown[] = [];
    Object.assign(d.ctx.runtime, { notify: (input: unknown) => notices.push(input) });
    await show(d, "endue.terminal");
    await show(d, "endue.mail");
    d.holds("endue.terminal", true);
    d.holds("endue.mail", true);
    expect(await d.commands.run(CLOSE_ALL)).toEqual({
      closed: 3,
      kept: ["endue.mail"],
      away: ["endue.terminal"],
    });
    expect(d.here()).toEqual(["endue.mail"]);
    expect(d.store.get().drawer.map((item) => item.placement?.id)).toEqual(["endue.terminal"]);
    expect(notices).toHaveLength(1);
    // Nobody was asked whether its program ends.
    expect(d.asked.map(({ apps }) => apps)).toEqual([["endue.mail"]]);
    // One that was there before is none of these.
    await show(d, "endue.sheets");
    const rest = { except: ["endue.mail"] };
    expect(await d.commands.run(CLOSE_ALL, rest)).toEqual({ closed: 1, kept: [] });
  });

  it("leaves a window out of the canvas where it is", async () => {
    const d = await desk();
    await d.commands.run(POP_OUT, { window: "notes" });
    expect(await d.commands.run(CLOSE_ALL)).toEqual({ closed: 2, kept: [] });
    expect(d.store.get().wm.layouts["1"]?.surfaces.map((p) => p.id)).toEqual(["notes"]);
  });
});
