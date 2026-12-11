// endue.terminal.focus with `process` (#869): the board names a run's tab by the process the
// desk started for its shell (a run's `open.process`), so Show focuses that tab; a process no tab
// holds focuses nothing and says so.
import { describe, expect, it } from "vitest";
import { mount } from "./harness";

describe("focusing a terminal by its process", () => {
  it("focuses the tab that holds a process", async () => {
    const m = await mount();
    expect(await m.host.command("endue.terminal.new")).toBe("t-2");
    const held = m.app.sessions().find((s) => s.id === "t-1");
    expect(held?.procId).toBe("p1");
    m.view.shown.length = 0;
    m.view.focused.length = 0;

    expect(await m.host.command("endue.terminal.focus", { process: "p1" })).toBe("t-1");
    expect(m.view.shown).toEqual(["t-1"]);
    expect(m.view.focused).toEqual(["t-1"]);

    await expect(m.host.command("endue.terminal.focus", { process: "p-9" })).rejects.toThrow(
      /No terminal holds the process p-9/,
    );
    expect(m.view.shown).toEqual(["t-1"]);
    expect(m.view.focused).toEqual(["t-1"]);
    expect(m.app.ids()).toEqual(["t-1", "t-2"]);
  });
});
