// @vitest-environment jsdom
// Threads that follow the canvas's zoom and pan (ADR 0770, ADR 0550): a window's box is where the
// desk draws it, as large as its zoom, and a thread to a window off the screen stops at the edge
// with a chip that says where it goes and brings it into sight.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ManualClock } from "../clock";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { Ticker } from "../shell/ticker";
import { windowBox } from "./errand-targets";
import { mountThreadCanvas, waysOf } from "./thread-canvas";
import { EDGE, edgeLabel, edgeToward } from "./thread-edge";
import type { PlacedThread } from "./threads";

const thread = (more: Partial<PlacedThread> = {}): PlacedThread => ({
  id: "1:app:endue.terminal",
  task: 1,
  place: "app:endue.terminal",
  kind: "app",
  name: "Terminal",
  provider: "endue.terminal",
  colour: "gold",
  phase: "faded",
  since: 0,
  level: 0.4,
  calls: 1,
  lead: true,
  windows: ["t1"],
  ...more,
});

function at(el: HTMLElement, box: { left: number; top: number; width: number; height: number }) {
  const r = {
    ...box,
    x: box.left,
    y: box.top,
    right: box.left + box.width,
    bottom: box.top + box.height,
  };
  el.getBoundingClientRect = () => ({ ...r, toJSON: () => r }) as DOMRect;
  el.getClientRects = () => [r] as unknown as DOMRectList;
  Object.defineProperty(el, "clientWidth", { value: box.width, configurable: true });
  Object.defineProperty(el, "clientHeight", { value: box.height, configurable: true });
  return el;
}

describe("threads with the canvas zoomed or panned", () => {
  let store: Store;
  let shell: HTMLElement;
  let clock: ManualClock;
  const placed = (id: string, x: number, y: number) => ({
    id,
    z: 0,
    rect: { x, y, w: 400, h: 300 },
  });

  beforeEach(() => {
    clock = new ManualClock();
    const s = emptyState("ko");
    const place = (id: string) => ({
      id,
      app: "endue.terminal",
      x: 0,
      y: 0,
      w: 9,
      h: 9,
      pinned: false,
    });
    store = new Store({
      ...s,
      wm: {
        ...s.wm,
        windows: { [s.wm.here]: [place("t1"), place("t2")] },
        front: [placed("t1", 2400, 300), placed("t2", 200, 200)],
      },
    });
    shell = at(document.createElement("div"), { left: 0, top: 0, width: 1440, height: 900 });
    const body = at(document.createElement("div"), {
      left: 656,
      top: 700,
      width: 128,
      height: 138,
    });
    body.className = "eris-body";
    shell.append(body);
    document.body.append(shell);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      new Proxy({}, { get: () => () => undefined, set: () => true }) as CanvasRenderingContext2D,
    );
  });

  afterEach(() => {
    shell.remove();
    vi.restoreAllMocks();
  });

  it("measures a window where the desk draws it, as large as the zoom", () => {
    expect(windowBox(shell, "t2", { store })).toEqual({ x: 200, y: 200, w: 400, h: 300 });
    store.set({ zoom: { [store.get().desktop]: 0.5 } });
    expect(windowBox(shell, "t2", { store })).toEqual({ x: 100, y: 100, w: 200, h: 150 });
  });

  it("stops a way to a window off the screen just inside its edge, toward it", () => {
    const edge = edgeToward({ x: 720, y: 769 }, { x: 2400, y: 300, w: 400, h: 300 }, 1440, 900);
    expect(edge?.x).toBeCloseTo(1440 - EDGE);
    expect(edgeToward({ x: 720, y: 769 }, { x: 1300, y: 300, w: 400, h: 300 }, 1440, 900)).toBe(
      undefined,
    );
    const [way] = waysOf(shell, new Map([["t1", { x: 2400, y: 300, w: 400, h: 300 }]]), [thread()]);
    expect(way?.edge).toBe(true);
    expect(way?.to.x).toBeCloseTo(1440 - EDGE);
    expect(edgeLabel("ko", "터미널", way?.to ?? { x: 0, y: 0 }, { width: 1440, height: 900 })).toBe(
      "→ 터미널 · 화면 밖",
    );
    expect(edgeLabel("en", "Terminal", { x: EDGE, y: 450 }, { width: 1440, height: 900 })).toBe(
      "← Terminal · off screen",
    );
  });

  it("puts a chip at the edge that brings the window into sight", () => {
    const ran: Array<[string, unknown]> = [];
    const runtime = {
      commands: {
        run: (id: string, args: unknown) => {
          ran.push([id, args]);
          return Promise.resolve();
        },
      },
    } as unknown as ShellCtx["runtime"];
    const end = mountThreadCanvas(shell, {
      store,
      ticker: new Ticker(clock),
      reduced: () => false,
      runtime,
    });
    store.set({ erisThreads: [thread()] });
    clock.advance(16);
    const chip = shell.querySelector<HTMLElement>(".eris-thread-edge");
    expect(chip?.textContent).toBe("→ Terminal · 화면 밖");
    expect(chip?.dataset.window).toBe("t1");
    chip?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(ran).toEqual([["desk.windows.focus", { window: "t1" }]]);
    // Zoomed out, the window is on the screen again: the way ends on its frame, with no chip.
    store.set({ zoom: { [store.get().desktop]: 0.5 } });
    clock.advance(16);
    expect(shell.querySelector(".eris-thread-edge")).toBeNull();
    end();
  });
});
