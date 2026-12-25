// @vitest-environment jsdom
// The palette beside the desk's talk line (ADR 0732, ADR 0755): in the desk the person searches and
// picks on the line, so desk.palette.open and desk.palette.pick go there when the desk has one, and
// this window asks only where the line cannot (under a dialog).
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Command, mount } from "./harness";

afterEach(() => {
  vi.useRealTimers();
});

const FIND = { id: "desk.shell.find", title: "Search from the talk line", provider: "desk" };
const PICK = { id: "desk.shell.pick", title: "Pick one on the talk line", provider: "desk" };
const rename: Command = {
  id: "desk.shell.desktop-rename",
  title: "Rename the desktop",
  argsSchema: {
    type: "object",
    properties: { name: { type: "string" }, side: { type: "string", enum: ["left", "right"] } },
    required: ["name", "side"],
  },
};
const ITEMS = [
  { id: "left", label: "Left" },
  { id: "right", label: "Right" },
];

/** A palette whose desk has a talk line that answers `line(id, args)` for its commands. */
async function beside(line: (id: string, args: unknown) => unknown) {
  const palette = await mount({ commands: [FIND, PICK, rename] });
  // Mounting opened it once, before the line answered: closed again, as Escape does.
  palette.key("Escape");
  palette.surface.show.mockClear();
  palette.surface.hide.mockClear();
  const run = palette.run.getMockImplementation();
  palette.run.mockImplementation(async (id: string, ...rest: unknown[]) =>
    id === FIND.id || id === PICK.id ? line(id, rest[0]) : run?.(id, ...(rest as [])),
  );
  return palette;
}

describe("the palette's key in a desk with a talk line", () => {
  it("opens the talk line, and the palette's window stays away", async () => {
    const palette = await beside(() => true);
    await palette.open();
    expect(palette.run).toHaveBeenCalledWith(FIND.id, {});
    expect(palette.surface.show).not.toHaveBeenCalled();
    // What a caller asked to search for goes with it.
    await palette.open({ query: "notes" });
    expect(palette.run).toHaveBeenCalledWith(FIND.id, { query: "notes" });
    expect(palette.surface.show).not.toHaveBeenCalled();
  });

  it("shows its own window when the line does not take it", async () => {
    // Under a dialog, or while an app holds the bottom edge, the line answers false.
    const palette = await beside(() => false);
    await palette.open();
    expect(palette.surface.show).toHaveBeenCalledTimes(1);
    expect(palette.ids()).toContain(rename.id);
    // The line's own commands are not this window's to offer.
    expect(palette.ids()).not.toContain(PICK.id);
    expect(palette.ids()).not.toContain(FIND.id);
  });
});

describe("one of many in a desk with a talk line", () => {
  const ask = (palette: Awaited<ReturnType<typeof mount>>, args: unknown) =>
    palette.callbacks.get("desk.palette.pick")?.(args);

  it("is asked on the line, and its answer is the line's", async () => {
    const palette = await beside((id) => (id === PICK.id ? { id: "right" } : true));
    const args = { title: "Which side?", items: ITEMS };
    await expect(ask(palette, args)).resolves.toBe("right");
    expect(palette.run).toHaveBeenCalledWith(PICK.id, args);
    expect(palette.surface.show).not.toHaveBeenCalled();
  });

  it("cancelled on the line is cancelled for whoever asked", async () => {
    const palette = await beside(() => {
      throw Object.assign(new Error("nothing was picked"), { code: "cancelled" });
    });
    await expect(ask(palette, { items: ITEMS })).rejects.toThrow("desk.palette.pick");
    expect(palette.surface.show).not.toHaveBeenCalled();
  });

  it("is asked in this window where the line declines it", async () => {
    const palette = await beside(() => ({ declined: true }));
    const answered = ask(palette, { title: "Which side?", items: ITEMS });
    await vi.advanceTimersByTimeAsync(0);
    expect(palette.surface.show).toHaveBeenCalledTimes(1);
    expect(palette.ids()).toEqual(["left", "right"]);
    palette.key("ArrowDown");
    palette.key("Enter");
    await expect(answered).resolves.toBe("right");
  });

  it("is asked in this window when the desk has no line", async () => {
    const palette = await mount({ commands: [rename] });
    palette.key("Escape");
    const answered = palette.callbacks.get("desk.palette.pick")?.({ items: ITEMS });
    await vi.advanceTimersByTimeAsync(0);
    expect(palette.ids()).toEqual(["left", "right"]);
    palette.key("Enter");
    await expect(answered).resolves.toBe("left");
    expect(palette.run).not.toHaveBeenCalledWith(PICK.id, expect.anything());
  });
});
