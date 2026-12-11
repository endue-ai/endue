// @vitest-environment jsdom
// What a sweep sees (ADR 0296, ADR 0565): the windows of the desktop in front where the compositor
// draws them, read from the window manager's desk (a normal window at the canvas's zoom, a floating
// one as laid out, a held one where it is held), and the agents' floating profiles where they float.
import { afterEach, describe, expect, it } from "vitest";
import type { SurfacePlacement } from "../modes/types";
import { desktopId } from "../shell/actions";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { heldWindows } from "../wm/host";
import { floatsSeen, stillPicked, windowsSeen } from "./picked";

afterEach(() => document.body.replaceChildren());

const box = (x: number, y: number, w: number, h: number) =>
  ({ x, y, width: w, height: h, left: x, top: y, right: x + w, bottom: y + h }) as DOMRect;

function placed(id: string, x: number, y: number, more: Partial<SurfacePlacement> = {}) {
  return { id, app: `endue.${id}`, x, y, w: 400, h: 300, pinned: false, ...more };
}

/** A desk of windows laid out at their placements, each with a section in `root`. */
function desk(windows: SurfacePlacement[], zoom = 1) {
  const root = document.createElement("div");
  root.getBoundingClientRect = () => box(0, 0, 1440, 900);
  document.body.append(root);
  for (const p of windows) {
    const section = document.createElement("section");
    section.className = "surface";
    section.dataset.surface = p.id;
    section.innerHTML = `<header class="surface-title">${p.id} title</header>`;
    root.append(section);
  }
  const store = new Store(emptyState("en"));
  store.set((s) => ({
    zoom: { [desktopId(s)]: zoom },
    wm: {
      ...s.wm,
      here: desktopId(s),
      windows: { [desktopId(s)]: windows },
      front: windows.map((p, z) => ({ id: p.id, rect: { x: p.x, y: p.y, w: p.w, h: p.h }, z })),
    },
  }));
  const held = heldWindows();
  return { root, store, held, ctx: { store, held } as unknown as ShellCtx };
}

describe("windows a sweep sees", () => {
  it("are where they are drawn: normal ones zoomed, floating ones as laid out, a held one held", () => {
    const { root, held, ctx } = desk(
      [placed("one", 100, 200), placed("two", 700, 100, { floating: true }), placed("three", 0, 0)],
      0.5,
    );
    held.hold("three", { x: 200, y: 400, w: 400, h: 300 });
    expect(windowsSeen(root, ctx)).toEqual([
      { id: "one", title: "one title", app: "endue.one", box: { x: 50, y: 100, w: 200, h: 150 } },
      { id: "two", title: "two title", app: "endue.two", box: { x: 700, y: 100, w: 400, h: 300 } },
      {
        id: "three",
        title: "three title",
        app: "endue.three",
        box: { x: 100, y: 200, w: 200, h: 150 },
      },
    ]);
  });

  it("leaves out a window the page lays out nowhere", () => {
    const { root, ctx } = desk([placed("one", 100, 200)]);
    root.querySelector("section")?.remove();
    expect(windowsSeen(root, ctx)).toEqual([]);
  });

  it("moves the selected ones the group's distance, but a held, a pinned or a filled one", () => {
    const { root, store, held, ctx } = desk([
      placed("one", 100, 100),
      placed("two", 600, 100),
      placed("pinned", 100, 500, { pinned: true }),
      placed("filled", 600, 500, { floating: true, fill: "right" }),
      placed("other", 1000, 500),
    ]);
    store.set((s) => ({
      sweep: { ...s.sweep, selected: ["one", "two", "pinned", "filled"] },
    }));
    held.hold("one", { x: 140, y: 120, w: 400, h: 300 });
    const at = Object.fromEntries(
      windowsSeen(root, ctx, { dx: 40, dy: 20 }).map((w) => [w.id, [w.box.x, w.box.y]]),
    );
    expect(at).toEqual({
      one: [140, 120],
      two: [640, 120],
      pinned: [100, 500],
      filled: [600, 500],
      other: [1000, 500],
    });
  });
});

describe("profiles a sweep sees", () => {
  it("are each profile's box on the desk, by view", () => {
    const root = document.createElement("div");
    root.getBoundingClientRect = () => box(10, 20, 1440, 900);
    const float = (view: string, x: number, y: number) => {
      const el = document.createElement("div");
      el.className = "agent-float";
      el.dataset.view = view;
      el.getBoundingClientRect = () => box(x, y, 96, 76);
      root.append(el);
    };
    float("local:claude", 110, 220);
    float("agent:mira", 0, 0);
    (root.lastElementChild as HTMLElement).getBoundingClientRect = () => box(0, 0, 0, 0);
    document.body.append(root);
    expect(floatsSeen(root)).toEqual([
      { id: "local:claude", box: { x: 100, y: 200, w: 96, h: 76 } },
    ]);
  });
});

describe("what stays picked", () => {
  it("windows on the desktop in front and profiles still floating", () => {
    const { store } = desk([placed("one", 0, 0)]);
    store.set((s) => ({
      floats: [{ view: "local:claude" }],
      sweep: { ...s.sweep, selected: ["one", "gone"], floats: ["local:claude", "agent:away"] },
    }));
    expect(stillPicked(store.get())).toEqual({ selected: ["one"], floats: ["local:claude"] });
    store.set((s) => ({ sweep: { ...s.sweep, selected: ["one"], floats: ["local:claude"] } }));
    expect(stillPicked(store.get())).toBeUndefined();
  });
});
