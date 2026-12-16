// A window's tabs on the runtime's side (ADR 0270): a new tab opens another window of the window's
// app (ADR 0212) and tells desk-wm of the tab first, stepping shows the tab beside, and closing
// a tab unmounts its app's window alone. Which tabs a window takes is desk-wm's
// (crates/desk-wm/tests/tabs.rs).
import { describe, expect, it, vi } from "vitest";
import { Buffers } from "../buffers";
import { AppInstances } from "../instances";
import type { RuntimeApps } from "../runtime-api";
import { tabsOf } from "../surface/tree";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";
import { settled, windowsOf } from "./actions";
import { Store, sampleState } from "./state";
import {
  closeTab,
  closeWindowInUse,
  focusTab,
  newFocusedWindow,
  newTab,
  newWindow,
  showTabAt,
  stepTab,
} from "./windows";

const epoch = Date.parse("2026-10-28T09:00:00.000Z");

/** The shell over desk-wm, with apps `p.a` and `p.b` handed over in slots 0 and 1. */
async function ctx() {
  const wm = testWindowManager();
  const store = new Store(sampleState("en", epoch));
  wm.connect((published) => takeDesk(store, published));
  const shortcuts = { focused: null as string | null };
  const focusSurface = vi.fn((id: string | null) => {
    shortcuts.focused = id;
  });
  // As the app host opens another window of an app: its key is told first, then its surface
  // is handed over.
  const open = new AppInstances();
  const adopt = (id: string) => {
    open.add(id);
    return wm.edit([{ op: "adopt", id, title: id }]);
  };
  const unmount = vi.fn((id: string) => {
    open.delete(id);
    void wm.edit([{ op: "release", id }]);
  });
  type Another = NonNullable<RuntimeApps["another"]>;
  const another = vi.fn<Another>((app, before, taken) => {
    const key = open.mint(app, taken);
    before?.(key);
    void adopt(key);
    return key;
  });
  await Promise.all(["p.a", "p.b"].map(adopt));
  return {
    store,
    wm,
    unmount,
    another,
    shortcuts,
    runtime: {
      shortcuts,
      focusSurface,
      followSurface: focusSurface,
      apps: { unmount, another },
      buffers: new Buffers(),
    } as never,
    bridge: undefined as never,
    now: () => 1000,
    wall: () => epoch + 1000,
    tr: (key: string) => key,
  };
}

describe("a window's tabs (ADR 0270)", () => {
  const tabs = (c: Awaited<ReturnType<typeof ctx>>, id: string) => {
    const window = windowsOf(c.store.get()).find((p) => p.id === id);
    return window ? tabsOf(window).map((t) => t.view) : [];
  };

  it("a new tab is another window of the window's app, in that window", async () => {
    const c = await ctx();
    await focusTab(c, "p.a");
    expect(await newTab(c)).toBe("p2");
    await settled(c);
    expect(c.another).toHaveBeenCalledWith("p.a", expect.any(Function), expect.any(Function));
    const s = c.store.get();
    expect(tabs(c, "p.a")).toEqual(["app:p.a", "app:p.a@2"]);
    // The app's second window is that tab: it never has a window of its own.
    expect(windowsOf(s).map((p) => p.id)).not.toContain("p.a@2");
    expect([s.focused, s.tab, s.wm.focusedApp]).toEqual(["p.a", "p2", "p.a@2"]);
  });

  it("a window named, not the one in use, takes the tab", async () => {
    const c = await ctx();
    await focusTab(c, "p.a");
    await newTab(c, "p.b");
    await settled(c);
    expect(tabs(c, "p.b")).toEqual(["app:p.b", "app:p.b@2"]);
    expect(tabs(c, "p.a")).toEqual(["app:p.a"]);
  });

  it("a new tab is no window of the app that another window has, though that one is closed (issue 1049)", async () => {
    const c = await ctx();
    await focusTab(c, "p.a");
    const second = await newFocusedWindow(c);
    // The first one is at a place of its own, and its app closes it.
    await c.wm.edit([
      {
        op: "place",
        placement: { id: "p.a", app: "p.a", x: 700, y: 400, w: 500, h: 320, pinned: false },
      },
    ]);
    c.unmount("p.a");
    await settled(c);
    expect(await newTab(c, second)).toBe("p2");
    await settled(c);
    expect(tabs(c, second)).toEqual(["app:p.a@2", "app:p.a@3"]);
    // Opened again it is where it was.
    await c.wm.edit([{ op: "adopt", id: "p.a", title: "p.a" }]);
    expect(tabs(c, "p.a")).toEqual(["p.a"]);
  });

  it("a window of the shell's own view takes no tab, and no app opens a window for it", async () => {
    const c = await ctx();
    const id = await newWindow(c);
    expect(await newTab(c)).toBeUndefined();
    expect(c.another).not.toHaveBeenCalled();
    expect(tabs(c, id)).toEqual(["launcher"]);
  });

  it("a new window of the focused app is a separate instance", async () => {
    const c = await ctx();
    await focusTab(c, "p.a");
    await newTab(c);
    const id = await newFocusedWindow(c);
    expect(id).toBe("p.a@3");
    expect(c.another).toHaveBeenLastCalledWith("p.a");
    expect(tabs(c, "p.a")).toEqual(["app:p.a", "app:p.a@2"]);
    expect(tabs(c, id)).toEqual(["app:p.a@3"]);
    expect(c.shortcuts.focused).toBe("p.a@3");
  });

  it("stepping shows the tab beside, whose app takes the keys", async () => {
    const c = await ctx();
    await focusTab(c, "p.a");
    await newTab(c);
    await settled(c);
    await stepTab(c, 1);
    expect(c.store.get().tab).toBe("p1");
    expect(c.shortcuts.focused).toBe("p.a");
    await stepTab(c, -1);
    expect(c.store.get().tab).toBe("p2");
    expect(c.shortcuts.focused).toBe("p.a@2");
  });

  it("closing a tab unmounts its app's window alone, and the window shows the one left", async () => {
    const c = await ctx();
    await focusTab(c, "p.a");
    await newTab(c);
    await settled(c);
    await closeTab(c, "p.a", "p1");
    expect(c.unmount).toHaveBeenCalledWith("p.a");
    expect(c.unmount).toHaveBeenCalledTimes(1);
    expect(tabs(c, "p.a")).toEqual(["app:p.a@2"]);
    expect(c.store.get().wm.focusedApp).toBe("p.a@2");
  });

  it("⌘1…⌘8 show a tab by its place and ⌘9 the last; past the last nothing moves (ADR 0777)", async () => {
    const c = await ctx();
    await focusTab(c, "p.a");
    await newTab(c);
    await settled(c);
    await newTab(c);
    await settled(c);
    expect(tabs(c, "p.a")).toEqual(["app:p.a", "app:p.a@2", "app:p.a@3"]);
    await showTabAt(c, 1);
    expect(c.store.get().tab).toBe("p1");
    expect(c.shortcuts.focused).toBe("p.a");
    await showTabAt(c, 0);
    expect(c.store.get().tab).toBe("p3");
    expect(c.shortcuts.focused).toBe("p.a@3");
    await showTabAt(c, 2);
    await showTabAt(c, 5);
    expect(c.store.get().tab).toBe("p2");
    expect(c.shortcuts.focused).toBe("p.a@2");
  });

  it("⇧⌘W closes the window in use with every tab, and leaves the others (ADR 0777)", async () => {
    const c = await ctx();
    await focusTab(c, "p.a");
    await newTab(c);
    await settled(c);
    await closeWindowInUse(c);
    await settled(c);
    const ids = windowsOf(c.store.get()).map((p) => p.id);
    expect(ids).not.toContain("p.a");
    expect(ids).toContain("p.b");
    expect(c.unmount).toHaveBeenCalledWith("p.a");
    expect(c.unmount).toHaveBeenCalledWith("p.a@2");
  });

  it("with no window in use, ⌘1 and ⇧⌘W do nothing", async () => {
    const c = await ctx();
    c.store.set({ focused: null });
    await showTabAt(c, 1);
    await closeWindowInUse(c);
    expect(windowsOf(c.store.get()).map((p) => p.id)).toEqual(["p.a", "p.b"]);
    expect(c.unmount).not.toHaveBeenCalled();
  });
});
