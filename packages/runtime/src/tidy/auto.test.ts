import { describe, expect, it } from "vitest";
import { defineArrangeCommands, RESTORE } from "../arrange/commands";
import { islandDesk, row, task, win } from "../islands/fixtures";
import { mountIslands } from "../islands/mount";
import type { SurfacePlacement } from "../modes/types";
import { mountMakingRoom, NOTE_MS, SETTLE_MS } from "./auto";
import { defineTidyCommands, MAKE_ROOM } from "./commands";
import { MAKING_ROOM, type MakingRoom } from "./settings";

// The desk makes room by itself (ADR 0803), on the real window manager: the person's notes
// window is in use at 200, 200 (400 × 300), and a window opens over it.
const NOTES = { x: 200, y: 200, w: 400, h: 300 };
const OVER = { x: 232, y: 232, w: 500, h: 400 };
const BESIDE = { x: 612, y: 200, w: 500, h: 400 };

async function desk(mode?: MakingRoom, islands = false, started?: Promise<void>) {
  const d = await islandDesk();
  if (mode) d.settings.set(MAKING_ROOM, mode);
  if (started) d.ctx.started = started;
  defineArrangeCommands(d.ctx);
  defineTidyCommands(d.ctx);
  if (islands) mountIslands(d.ctx);
  mountMakingRoom(d.ctx);
  /** A window opens and takes the keys, as an app's does. */
  const opens = async (id: string, at = OVER) => {
    await d.open(id, at);
    await d.settle();
  };
  /** Press the button of the last notice. */
  const press = async () => {
    const action = d.notices.at(-1)?.actions?.[0];
    if (action) await d.commands.run(action.command, action.args);
    await d.settle();
  };
  return { ...d, opens, press };
}

describe("a new window that covers the window in use", () => {
  it("is put beside it, with a line that offers Undo", async () => {
    const d = await desk();
    await d.opens("mail");
    expect(d.at("mail")).toEqual(BESIDE);
    expect(d.at("notes")).toEqual(NOTES);
    // The new window keeps the keys it opened with.
    expect(d.store.get().focused).toBe("mail");
    expect(d.notices).toHaveLength(1);
    expect(d.notices[0]).toMatchObject({
      caller: "desk",
      title: "Put “mail” beside “Notes”",
      passes: NOTE_MS,
      actions: [{ label: "Undo", command: RESTORE }],
    });
    await d.press();
    expect(d.at("mail")).toEqual(OVER);
  });

  it("asks with a line when the person wants to be asked, and moves it on their word", async () => {
    const d = await desk("ask");
    await d.opens("mail");
    expect(d.at("mail")).toEqual(OVER);
    expect(d.notices[0]).toMatchObject({
      title: "“mail” and “Notes” overlap",
      passes: NOTE_MS,
      actions: [
        { label: "Put beside", command: MAKE_ROOM, args: { window: "mail", for: "notes" } },
      ],
    });
    await d.press();
    expect(d.at("mail")).toEqual(BESIDE);
  });

  it("moves without a word when the person wants it quiet, and still goes back", async () => {
    const d = await desk("quiet");
    await d.opens("mail");
    expect(d.at("mail")).toEqual(BESIDE);
    expect(d.notices).toEqual([]);
    await d.commands.run(RESTORE);
    await d.settle();
    expect(d.at("mail")).toEqual(OVER);
  });

  it("stays when the person turned it off", async () => {
    const d = await desk("off");
    await d.opens("mail");
    expect(d.at("mail")).toEqual(OVER);
    expect(d.notices).toEqual([]);
  });

  it("is made smaller when the room beside is", async () => {
    const d = await desk();
    await d.opens("wide", { x: 232, y: 232, w: 1000, h: 500 });
    expect(d.at("wide")).toEqual({ x: 612, y: 200, w: 752, h: 500 });
  });

  it("makes room again for the next one, beside the window then in use", async () => {
    const d = await desk();
    await d.opens("mail");
    await d.opens("chat", { x: 644, y: 232, w: 420, h: 320 });
    // Mail is in use now. The only room beside it is at its left, over Notes, which is not.
    expect(d.at("chat")).toEqual({ x: 180, y: 200, w: 420, h: 320 });
    expect(d.at("mail")).toEqual(BESIDE);
    expect(d.notices).toHaveLength(2);
  });
});

describe("a new window the desk leaves alone", () => {
  it("covers nothing in use", async () => {
    const d = await desk();
    await d.opens("mail", { x: 700, y: 200, w: 500, h: 400 });
    expect(d.at("mail")).toEqual({ x: 700, y: 200, w: 500, h: 400 });
    expect(d.notices).toEqual([]);
  });

  it("has no free room beside the window in use", async () => {
    const d = await desk();
    await d.wm.edit([
      { op: "set-geometry", geometry: { id: "notes", x: 76, y: 72, w: 1288, h: 716 } },
    ]);
    await d.settle();
    await d.opens("mail");
    expect(d.at("mail")).toEqual(OVER);
    expect(d.notices).toEqual([]);
  });

  it("is her work's: it goes to its island", async () => {
    const d = await desk("tell", true);
    d.tasks(task(1, [row("endue.browser")]));
    await d.opens("endue.browser");
    expect(d.store.get().islands.owned["endue.browser"]).toBeDefined();
    expect(d.at("endue.browser")?.x).toBeGreaterThan(1440);
    expect(d.notices).toEqual([]);
  });

  it("came back to its own place", async () => {
    const d = await desk("off");
    await d.opens("mail");
    d.settings.set(MAKING_ROOM, "tell");
    await d.wm.edit([{ op: "close-window", id: "mail" }]);
    await d.settle();
    await d.wm.edit([{ op: "focus", window: "notes" }]);
    await d.settle();
    await d.opens("mail");
    expect(d.at("mail")).toEqual(OVER);
    expect(d.notices).toEqual([]);
  });

  it("opens with others at once, as a profile's windows do", async () => {
    const d = await desk();
    await d.wm.edit([
      { op: "place", placement: { id: "a", app: "a", ...OVER, pinned: false } },
      { op: "place", placement: { id: "b", app: "b", ...OVER, pinned: false } },
    ]);
    await d.settle();
    expect(d.at("a")).toEqual(OVER);
    expect(d.at("b")).toEqual(OVER);
  });

  it("is pinned, floats, or opens while the person is at an island", async () => {
    const d = await desk("tell", true);
    await d.opens("pin", { ...OVER, pinned: true } as typeof OVER);
    await d.wm.edit([{ op: "focus", window: "notes" }]);
    await d.settle();
    await d.opens("float", { ...OVER, floating: true } as typeof OVER);
    expect(d.at("pin")).toEqual(OVER);
    expect(d.at("float")).toEqual(OVER);
    await d.wm.edit([{ op: "focus", window: "notes" }]);
    d.store.set((s) => ({ islands: { ...s.islands, away: { line: 1, home: { x: 0, y: 0 } } } }));
    await d.opens("mail");
    expect(d.at("mail")).toEqual(OVER);
    expect(d.notices).toEqual([]);
  });

  it("opens before the desk's start is over: the desk is coming back", async () => {
    let start = () => {};
    const started = new Promise<void>((done) => {
      start = done;
    });
    const d = await desk("tell", false, started);
    await d.opens("mail");
    expect(d.at("mail")).toEqual(OVER);
    start();
    await d.settle();
    await d.wm.edit([{ op: "focus", window: "notes" }]);
    await d.settle();
    await d.opens("chat");
    expect(d.at("chat")).not.toEqual(OVER);
    expect(d.notices).toHaveLength(1);
  });

  it("comes in with a profile: the profile placed it", async () => {
    const d = await desk();
    d.store.set({ modeId: "work" });
    await d.opens("mail");
    expect(d.at("mail")).toEqual(OVER);
    expect(d.notices).toEqual([]);
    // A while later a window that opens is new again.
    d.clock.advance(SETTLE_MS);
    await d.wm.edit([{ op: "focus", window: "notes" }]);
    await d.settle();
    await d.opens("chat");
    expect(d.at("chat")).not.toEqual(OVER);
    expect(d.notices).toHaveLength(1);
  });

  it("comes back as the profile's places are put back", async () => {
    const d = await desk();
    const layout = (surfaces: SurfacePlacement[]) => ({
      surfaces,
      eris: null,
      rail: { visible: true },
      drawer: { visible: true },
    });
    // The profile places a plan over the notes; the session closed it.
    const saved = {
      list: d.store.get().wm.desktops,
      desktop: layout([]),
      desktops: { "1": layout([win("notes"), win("plan", OVER)]) },
    };
    await d.wm.edit([{ op: "saved", saved }]);
    await d.settle();
    expect(d.store.get().wm.ids).toEqual(["notes"]);
    expect(d.store.get().wm.dirty).toBe(true);
    await d.wm.edit([{ op: "revert" }]);
    await d.settle();
    expect(d.at("plan")).toEqual(OVER);
    expect(d.notices).toEqual([]);
  });
});
