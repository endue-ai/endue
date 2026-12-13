// @vitest-environment jsdom
// The palette beside the desk's talk line (ADR 0732): in the desk the person searches from the
// line, so desk.palette.open goes there when the desk has one, and a command the line chose that
// needs args is asked here (desk.palette.ask).
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Command, mount } from "./harness";

afterEach(() => {
  vi.useRealTimers();
});

const FIND = { id: "desk.shell.find", title: "Search from the talk line", provider: "desk" };
const rename: Command = {
  id: "desk.shell.desktop-rename",
  title: "Rename the desktop",
  argsSchema: {
    type: "object",
    properties: { name: { type: "string" }, side: { type: "string", enum: ["left", "right"] } },
    required: ["name", "side"],
  },
};

/** A palette whose desk has a talk line that answers `took` to desk.shell.find. */
async function beside(took: unknown) {
  const palette = await mount({ commands: [FIND, rename] });
  // Mounting opened it once, before the line answered: closed again, as Escape does.
  palette.key("Escape");
  palette.surface.show.mockClear();
  palette.surface.hide.mockClear();
  const run = palette.run.getMockImplementation();
  palette.run.mockImplementation(async (id: string, ...rest: unknown[]) =>
    id === FIND.id ? took : run?.(id, ...(rest as [])),
  );
  return palette;
}

describe("the palette's key in a desk with a talk line", () => {
  it("opens the talk line, and the palette's window stays away", async () => {
    const palette = await beside(true);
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
    const palette = await beside(false);
    await palette.open();
    expect(palette.surface.show).toHaveBeenCalledTimes(1);
    expect(palette.ids()).toContain(rename.id);
    // Its own list never offers the command that asks, nor the line's.
    expect(palette.ids()).not.toContain("desk.palette.ask");
  });
});

describe("a command the talk line chose that needs args", () => {
  const ask = (palette: Awaited<ReturnType<typeof mount>>, command: string) =>
    palette.callbacks.get("desk.palette.ask")?.({ command });

  it("is asked here one question at a time, then run", async () => {
    const palette = await beside(true);
    await ask(palette, rename.id);
    expect(palette.surface.show).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-testid="title"]')?.textContent).toContain("name");
    palette.type("Work");
    palette.key("Enter");
    await vi.advanceTimersByTimeAsync(0);
    expect(palette.ids()).toEqual(["left", "right"]);
    palette.key("Enter");
    await vi.advanceTimersByTimeAsync(0);
    expect(palette.run).toHaveBeenCalledWith(rename.id, { name: "Work", side: "left" });
  });

  it("Escape on the first question closes the window: there is no list here to go back to", async () => {
    const palette = await beside(true);
    await ask(palette, rename.id);
    palette.key("Escape");
    await vi.advanceTimersByTimeAsync(0);
    expect(palette.surface.hide).toHaveBeenCalledTimes(1);
    expect(palette.run).not.toHaveBeenCalledWith(rename.id, expect.anything());
  });

  it("one that needs none runs at once, and one the registry does not hold is refused", async () => {
    const palette = await beside(true);
    await ask(palette, FIND.id);
    expect(palette.run).toHaveBeenCalledWith(FIND.id);
    expect(palette.surface.show).not.toHaveBeenCalled();
    await expect(ask(palette, "example.gone")).rejects.toThrow(/no command example\.gone/);
  });
});
