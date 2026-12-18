import { describe, expect, it } from "vitest";
import { defineArrangeCommands, RESTORE } from "../arrange/commands";
import { islandDesk } from "../islands/fixtures";
import { defineTidyCommands } from "./commands";
import { hiddenOf } from "./pile";
import { AGAIN_MS, ASK_MS, mountPileAsk, PILE_COMMAND, PILE_MS } from "./pile-ask";
import { MAKING_ROOM, PILING, type Piling } from "./settings";

// When the windows pile up, the desk offers to lay them out (ADR 0814), on the real window
// manager: the person's notes window is in use at 200, 200 (400 × 300), and windows open over
// it, each a little lower and to the right, as nothing makes room for them.
const step = (n: number) => ({ x: 200 + 20 * n, y: 200 + 20 * n, w: 400, h: 300 });

async function desk(piling?: Piling, started?: Promise<void>) {
  const d = await islandDesk();
  d.settings.set(MAKING_ROOM, "off");
  if (piling) d.settings.set(PILING, piling);
  if (started) d.ctx.started = started;
  defineArrangeCommands(d.ctx);
  defineTidyCommands(d.ctx);
  mountPileAsk(d.ctx);
  let n = 0;
  /** A window opens over the last one, as an app's does. */
  const opens = async (...ids: string[]) => {
    for (const id of ids) {
      await d.open(id, step(++n));
      await d.settle();
    }
  };
  /** The while after the last window opened passes. */
  const later = async (ms = PILE_MS) => {
    d.clock.advance(ms);
    await d.settle();
  };
  /** Press the button `nth` of the last notice. */
  const press = async (nth = 0) => {
    const action = d.notices.at(-1)?.actions?.[nth];
    if (action) await d.commands.run(action.command, action.args);
    await d.settle();
  };
  const hidden = () => {
    const s = d.store.get();
    return hiddenOf(s.wm.front, new Set(s.wm.ids));
  };
  return { ...d, opens, later, press, hidden };
}

describe("a pile of windows", () => {
  it("is offered side by side once three are mostly hidden, and laid out on the person's word", async () => {
    const d = await desk();
    await d.opens("a", "b", "c");
    expect(d.notices).toEqual([]);
    await d.later();
    expect(d.hidden()).toEqual(["notes", "a", "b"]);
    expect(d.notices).toHaveLength(1);
    expect(d.notices[0]).toMatchObject({
      caller: "desk",
      title: "3 windows are hidden. Put them side by side?",
      passes: ASK_MS,
      actions: [
        { label: "Side by side", command: PILE_COMMAND, args: { answer: "tidy" } },
        { label: "Leave them", command: PILE_COMMAND, args: { answer: "leave" } },
      ],
    });
    await d.press();
    expect(d.hidden()).toEqual([]);
    expect(d.notices[1]).toMatchObject({
      title: "Put 4 windows side by side",
      passes: ASK_MS,
      actions: [
        { label: "Undo", command: RESTORE },
        { label: "Don't ask next time", command: PILE_COMMAND, args: { answer: "always" } },
      ],
    });
    await d.press();
    expect(d.at("a")).toEqual(step(1));
    expect(d.at("notes")).toEqual({ x: 200, y: 200, w: 400, h: 300 });
  });

  it("is read once the windows stop opening", async () => {
    const d = await desk();
    await d.opens("a");
    await d.later(1000);
    await d.opens("b");
    await d.later(1000);
    await d.opens("c");
    await d.later(1000);
    expect(d.notices).toEqual([]);
    await d.later(PILE_MS - 1000);
    expect(d.notices).toHaveLength(1);
  });

  it("is laid out without asking once the person said so, with Undo", async () => {
    const d = await desk();
    await d.opens("a", "b", "c");
    await d.later();
    await d.press();
    await d.press(1);
    expect(d.settings.get(PILING)).toBe("tidy");
    await d.commands.run(RESTORE);
    await d.settle();
    await d.opens("e", "f");
    await d.later();
    expect(d.hidden()).toEqual([]);
    expect(d.notices.at(-1)).toMatchObject({
      title: "Put 6 windows side by side",
      actions: [{ label: "Undo", command: RESTORE }],
    });
    expect(d.notices.at(-1)?.actions).toHaveLength(1);
  });

  it("left by the person is not offered again until it grows by two or a while passes", async () => {
    const d = await desk();
    await d.opens("a", "b", "c");
    await d.later();
    await d.press(1);
    expect(d.hidden()).toEqual(["notes", "a", "b"]);
    await d.opens("d");
    await d.later();
    expect(d.notices).toHaveLength(1);
    await d.opens("e");
    await d.later();
    expect(d.notices).toHaveLength(2);
    expect(d.notices[1]?.title).toBe("5 windows are hidden. Put them side by side?");
    d.clock.advance(AGAIN_MS);
    await d.opens("f");
    await d.later();
    expect(d.notices).toHaveLength(3);
  });

  it("is offered afresh once it went away and comes back", async () => {
    const d = await desk();
    await d.opens("a", "b", "c");
    await d.later();
    await d.press(1);
    for (const id of ["a", "b"]) await d.wm.edit([{ op: "close-window", id }]);
    await d.opens("d");
    await d.later();
    expect(d.notices).toHaveLength(1);
    await d.opens("e");
    await d.later();
    expect(d.notices).toHaveLength(2);
  });
});

describe("windows the desk leaves piled", () => {
  it("are two hidden, not three", async () => {
    const d = await desk();
    await d.opens("a", "b");
    await d.later();
    expect(d.notices).toEqual([]);
  });

  it("are left so when the person turned it off", async () => {
    const d = await desk("off");
    await d.opens("a", "b", "c");
    await d.later();
    expect(d.notices).toEqual([]);
  });

  it("are the person's while they are at an island", async () => {
    const d = await desk();
    d.store.set((s) => ({ islands: { ...s.islands, away: { line: 1, home: { x: 0, y: 0 } } } }));
    await d.opens("a", "b", "c");
    await d.later();
    expect(d.notices).toEqual([]);
  });

  it("open before the desk's start is over: the desk is coming back", async () => {
    const d = await desk(undefined, new Promise<void>(() => {}));
    await d.opens("a", "b", "c");
    await d.later();
    expect(d.notices).toEqual([]);
  });

  it("come in with a profile", async () => {
    const d = await desk();
    d.store.set({ modeId: "work" });
    await d.opens("a", "b", "c");
    await d.later();
    expect(d.notices).toEqual([]);
  });
});
