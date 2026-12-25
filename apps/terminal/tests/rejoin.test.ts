import { describe, expect, it } from "vitest";
import { type Commands, mount } from "./harness";

// A terminal that comes back to its sessions. After a reload the desk still holds each session's
// buffer; after its window was closed the desk let them go with the window, while the programs
// ran on in the core. A session that came back with no buffer was in no buffer list, and the
// program it ran was nobody's to ask about or to put in the drawer: its window closed without a
// word. It opens a new buffer now, and the desk hears of its work under that one.

/** The desk's buffer commands over the buffers it holds: one it does not hold cannot be updated. */
function deskHolding(held: Set<string>) {
  let opened = 100;
  const updates: Array<{ id: string; modified?: boolean; work?: string }> = [];
  const commands: Commands = {
    "desk.buffers.open": () => {
      opened += 1;
      held.add(`endue.terminal:${opened}`);
      return `endue.terminal:${opened}`;
    },
    "desk.buffers.update": (args) => {
      const update = args as { id: string; modified?: boolean; work?: string };
      if (!held.has(update.id)) throw new Error(`no buffer ${update.id} of endue.terminal`);
      updates.push(update);
      return {};
    },
    "desk.buffers.close": () => true,
  };
  return { commands, updates };
}

/** A terminal with one shell at work and one that ended, as its state was kept. */
async function kept() {
  const first = await mount({ later: () => () => {} });
  await first.host.command("endue.terminal.new");
  first.app.input("t-1", "npm run dev\r");
  first.host.emit({ event: "proc.exit", data: { procId: "p2", code: 0 } });
  await first.settle();
  return first.host.state;
}

describe("a terminal that comes back to its sessions", () => {
  it("after a reload keeps the buffers the desk still holds, and says its work again", async () => {
    const state = await kept();
    const desk = deskHolding(new Set(["endue.terminal:1", "endue.terminal:2"]));
    const again = await mount({ state, later: () => () => {}, commands: desk.commands });
    expect(again.ran("desk.buffers.open")).toEqual([]);
    expect(desk.updates).toContainEqual({ id: "endue.terminal:1", modified: true });
    expect(again.params("proc.spawn")).toEqual([]);
  });

  it("after its window was closed opens a buffer anew for each session that still runs", async () => {
    const state = await kept();
    const held = new Set<string>();
    const desk = deskHolding(held);
    const again = await mount({ state, later: () => () => {}, commands: desk.commands });
    // The shell that runs has a buffer again, and the desk knows it works; the one that ended has none.
    expect(again.ran("desk.buffers.open")).toEqual([{ name: "zsh" }]);
    expect([...held]).toEqual(["endue.terminal:101"]);
    expect(desk.updates).toContainEqual({ id: "endue.terminal:101", modified: true });
    expect(again.params("proc.spawn")).toEqual([]);
    // A close asks about it again: the session is protected as it was before the window closed.
    await expect(again.host.command("endue.terminal.close", { session: "t-1" })).rejects.toThrow(
      /running/,
    );
  });

  it("a desk that answers nothing for a buffer is taken to hold none", async () => {
    const state = await kept();
    let opened = 0;
    const again = await mount({
      state,
      later: () => () => {},
      commands: {
        "desk.buffers.open": () => {
          opened += 1;
          return `endue.terminal:${200 + opened}`;
        },
        "desk.buffers.update": (args) => {
          if ((args as { id: string }).id === "endue.terminal:1") throw new Error("gone");
          return {};
        },
      },
    });
    expect(opened).toBe(1);
    expect(again.ran("desk.buffers.update")).toContainEqual({
      id: "endue.terminal:201",
      modified: true,
    });
  });

  it("a desk that cannot open one leaves the session without, and the terminal still comes back", async () => {
    const state = await kept();
    const again = await mount({
      state,
      later: () => () => {},
      commands: {
        "desk.buffers.open": () => {
          throw new Error("no room");
        },
        "desk.buffers.update": () => {
          throw new Error("gone");
        },
      },
    });
    expect(again.view.opened.map((o) => o.id)).toEqual(["t-1", "t-2"]);
    expect(again.app.sessions().map((s) => s.id)).toEqual(["t-1", "t-2"]);
  });
});
