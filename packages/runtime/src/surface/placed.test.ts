// The shell wakes the apps its windows place (#590): one that started asleep has no surface,
// and a window showing only apps the runtime does not hold is not drawn.
import { describe, expect, it, vi } from "vitest";
import { baseMode, MODE, profileMode } from "../modes/profiles";
import type { SurfacePlacement } from "../modes/types";
import { Store, sampleState } from "../shell/state";
import { testWindowManager } from "../wm/testing";
import type { Edit } from "../wm/types";
import { takeDesk } from "../wm/view";
import { type SavedOpen, wakePlaced } from "./placed";

const at = (id: string, app: string, more: Partial<SurfacePlacement> = {}): SurfacePlacement => ({
  id,
  app,
  x: 100,
  y: 100,
  w: 400,
  h: 300,
  pinned: false,
  ...more,
});

describe("wakePlaced", () => {
  it("the windows of the desktop in front wake the apps they place, once asked and as the layout changes", async () => {
    const store = new Store(sampleState("en", 0));
    const wm = testWindowManager();
    wm.connect((published) => takeDesk(store, published));
    const wake = vi.fn();
    const ctx = { store, runtime: { apps: { wake } } } as never;
    const place = (desktop: string, placement: SurfacePlacement): Edit => ({
      op: "place",
      desktop,
      placement,
    });
    await wm.edit([
      // A profile's window named after its surface shows the app it names.
      place("1", at("terminal", "endue.terminal")),
      place(
        "1",
        at("window-1", "endue.window", {
          panes: {
            kind: "split",
            id: "s1",
            dir: "row",
            ratio: 0.5,
            a: { kind: "view", id: "p1", view: "app:endue.git" },
            b: { kind: "view", id: "p2", view: "launcher" },
          },
        }),
      ),
      place(
        "2",
        at("mail", "endue.mail", {
          panes: { kind: "view", id: "p1", view: "app:endue.mail" },
        }),
      ),
    ]);
    const placed = wakePlaced(ctx);
    placed.now();
    const woken = () => new Set(wake.mock.calls.map(([id]) => id));
    expect(woken()).toEqual(new Set(["endue.terminal", "endue.window", "endue.git"]));

    // The desktop with Mail comes to the front: its window wakes Mail.
    await wm.edit([{ op: "set-desktop", desktop: "2" }]);
    await Promise.resolve();
    expect(woken()).toContain("endue.mail");
    placed.off();
    wake.mockClear();
    await wm.edit([{ op: "set-desktop", desktop: "1" }]);
    await Promise.resolve();
    expect(wake).not.toHaveBeenCalled();
  });

  /** A desk on desk-wm whose Default profile places no window and whose Morning places one. */
  async function desk(saved?: SavedOpen) {
    const store = new Store(sampleState("en", 0));
    const base = baseMode(undefined);
    const desktops = { 1: { surfaces: [at("notes", "endue.notes")] } };
    const modes = [
      profileMode({ id: "default", name: "Default" }, base),
      profileMode({ id: "morning", name: "Morning", settings: { [MODE]: { desktops } } }, base),
    ];
    store.set({ modes, modeId: "default" });
    const wm = testWindowManager();
    wm.connect((published) => takeDesk(store, published));
    const wake = vi.fn();
    const open = vi.fn(async () => {});
    let changed = () => {};
    const profiles = {
      onChange: (listener: () => void) => {
        changed = listener;
        return () => {};
      },
    };
    const placed = wakePlaced({ store, runtime: { apps: { wake, open }, profiles } } as never);
    const opens = (...ids: string[]) =>
      wm.edit(ids.map((id): Edit => ({ op: "adopt", id, title: id })));
    const place = (desktop: string, id: string) =>
      wm.edit([{ op: "place", desktop, placement: at(id, id) }]);
    /** Another profile is in force: the shell follows, then desk.profiles says so. */
    const to = async (modeId: string) => {
      store.set({ modeId });
      changed();
      await Promise.resolve();
    };
    if (saved) placed.restore(saved);
    return { store, wm, wake, open, placed, opens, place, to };
  }

  it("a session that came back wakes nothing more, and a window closed under it stays closed on every desktop (ADR 0456)", async () => {
    const before = await desk();
    before.placed.now();
    await before.place("1", "test.kept");
    await before.place("2", "test.closed");
    await before.opens("test.kept", "test.closed", "test.slot");
    // Closed with Mod+W: their surfaces go, and what the layouts place stays.
    await before.wm.edit(["test.closed", "test.slot"].map((id): Edit => ({ op: "release", id })));
    expect(before.placed.saved()).toEqual({ closed: ["test.closed"] });

    const after = await desk(JSON.parse(JSON.stringify(before.placed.saved())));
    await after.place("1", "test.kept");
    await after.place("2", "test.closed");
    await after.place("2", "test.other");
    await Promise.resolve();
    after.placed.now();
    expect(after.wake).not.toHaveBeenCalled();
    await after.wm.edit([{ op: "set-desktop", desktop: "2" }]);
    await Promise.resolve();
    expect(after.wake.mock.calls).toEqual([["test.other"]]);
    // Opened again, it is no longer one to leave closed.
    await after.opens("test.closed");
    expect(after.placed.saved()).toEqual({});
  });

  it("a profile that places no window opens those open when it was last left; one that places some leaves that to its layout", async () => {
    const d = await desk();
    d.placed.now();
    await d.opens("test.one", "test.two", "test.two@2");
    await d.to("morning");
    expect(d.open).not.toHaveBeenCalled();
    expect(d.placed.saved().open).toEqual({ default: ["test.one", "test.two"] });
    await d.wm.edit([{ op: "release", id: "test.one" }]);
    await d.to("default");
    expect(d.open.mock.calls).toEqual([[["test.one", "test.two"]]]);
    // Saving the profile in force is no switch.
    await d.to("default");
    expect(d.open).toHaveBeenCalledTimes(1);

    // The next start knows it too.
    const after = await desk(JSON.parse(JSON.stringify(d.placed.saved())));
    await after.to("morning");
    after.placed.restore(d.placed.saved());
    after.placed.now();
    await after.to("default");
    expect(after.open.mock.calls).toEqual([[["test.one", "test.two"]]]);
  });
});
