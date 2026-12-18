// @vitest-environment jsdom
// The rail with each thing in one place on the edges (ADR 0816): the work tile is the one way to
// the work, Eris's and Fleet's too, so it always shows, counts hers and Fleet's, and its card opens
// her task panel and Fleet.
import { afterEach, describe, expect, it } from "vitest";
import { card, mount, parts, type Rig, settle, tileOf } from "./rail-fixtures";
import { TASKS_COMMAND } from "./task-panel";
import { task } from "./task-panel-fixtures";

describe("the work tile with each thing in one place", () => {
  let rig: Rig;
  afterEach(() => {
    rig.dispose();
    rig.root.remove();
  });

  it("shows while nothing runs, and its card says so and opens her tasks and Fleet", async () => {
    rig = mount({ edges: "one", has: [TASKS_COMMAND, "desk.fleet.open"] });
    await settle();
    expect(parts(rig.root)).toEqual(["clock", "progress", "listen", "separator", "arrange"]);
    const tile = tileOf(rig.root, "progress");
    expect(tile?.querySelector("svg")?.dataset.icon).toBe("tasks");
    expect(tile?.querySelector(".rail-word")?.textContent).toBe("tileWork");
    expect(tile?.dataset.tone).toBeUndefined();
    tile?.click();
    const body = card(rig.root, "progress");
    expect(body?.textContent).toContain("cardNoWork");
    body?.querySelector<HTMLElement>('[data-key="rail-her-tasks"]')?.click();
    await settle();
    expect(rig.run).toHaveBeenCalledWith(TASKS_COMMAND, undefined);
    expect(rig.store.get().popover).toBeNull();
    tileOf(rig.root, "progress")?.click();
    card(rig.root, "progress")?.querySelector<HTMLElement>('[data-key="rail-fleet"]')?.click();
    await settle();
    expect(rig.run).toHaveBeenCalledWith("desk.fleet.open", undefined);
  });

  it("counts her work, and wears the warning tone while any of it waits for the person", async () => {
    rig = mount({ edges: "one", has: [TASKS_COMMAND] });
    await settle();
    rig.store.set({ erisTasks: [task(1, 1), task(2, 2, { state: "waiting" })] });
    const tile = tileOf(rig.root, "progress");
    expect(tile?.querySelector(".rail-value")?.textContent).toBe("2");
    expect(tile?.dataset.tone).toBe("warning");
    expect(tile?.getAttribute("aria-label")).toBe('tasks {"r":1,"w":1}');
    tile?.click();
    expect(card(rig.root, "progress")?.textContent).toContain('cardHerCount {"r":1,"w":1}');
  });

  it("counts the runs Fleet says need the person", async () => {
    rig = mount({ edges: "one" });
    await settle();
    rig.store.set({ fleet: { on: true, total: 3 } });
    const tile = tileOf(rig.root, "progress");
    expect(tile?.querySelector(".rail-value")?.textContent).toBe("3");
    expect(tile?.dataset.tone).toBe("warning");
    tile?.click();
    expect(card(rig.root, "progress")?.textContent).toContain('fleetNeeds {"n":3}');
  });

  it("is the work in progress alone with every way there", async () => {
    rig = mount({ edges: "all", has: [TASKS_COMMAND] });
    await settle();
    rig.store.set({ erisTasks: [task(1, 1)], fleet: { on: true, total: 3 } });
    expect(tileOf(rig.root, "progress")).toBeNull();
  });
});
