// @vitest-environment jsdom
// Reduced motion and her threads (ADR 0767, W-16 of #1493): nothing of them grows, runs or
// breathes; the canvas draws them once and stands, and a line's chip stands where it stays at once.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ManualClock } from "../clock";
import { emptyState, Store } from "../shell/state";
import { Ticker } from "../shell/ticker";
import { mountThreadCanvas } from "./thread-canvas";
import { RIDE_MS } from "./thread-chips";
import type { PlacedThread } from "./threads";

const thread = (more: Partial<PlacedThread> = {}): PlacedThread => ({
  id: "1:app:endue.mail",
  task: 1,
  place: "app:endue.mail",
  kind: "app",
  name: "Mail",
  provider: "endue.mail",
  colour: "gold",
  phase: "out",
  since: 0,
  level: 1,
  calls: 1,
  lead: true,
  windows: ["w1"],
  ...more,
});

/** Lay `el` out at `box` for jsdom, which lays nothing out. */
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
  return el;
}

describe("her threads with reduced motion", () => {
  let clock: ManualClock;
  let store: Store;
  let shell: HTMLElement;
  /** Calls on the canvas's pen: what it drew. */
  let penCalls = 0;

  beforeEach(() => {
    clock = new ManualClock();
    const s = emptyState("en");
    const placed = { id: "w1", app: "endue.mail", x: 0, y: 0, w: 9, h: 9, pinned: false };
    store = new Store({ ...s, wm: { ...s.wm, windows: { [s.wm.here]: [placed] } } });
    shell = at(document.createElement("div"), { left: 0, top: 0, width: 1440, height: 900 });
    const body = at(document.createElement("div"), { left: 600, top: 40, width: 128, height: 138 });
    body.className = "eris-body";
    const window = at(document.createElement("section"), {
      left: 900,
      top: 500,
      width: 400,
      height: 300,
    });
    window.className = "surface";
    window.dataset.surface = "w1";
    shell.append(body, window);
    document.body.append(shell);
    penCalls = 0;
    const pen = new Proxy(
      {},
      {
        get: (_, key) =>
          key === "fillStyle"
            ? ""
            : () => {
                penCalls++;
              },
        set: () => true,
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      pen as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(60);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(18);
  });

  afterEach(() => {
    shell.remove();
    vi.restoreAllMocks();
  });

  const mount = (reduced: boolean) =>
    mountThreadCanvas(shell, { store, ticker: new Ticker(clock), reduced: () => reduced });

  it("draws a thread growing out once and stands, where without it the light runs frame after frame", () => {
    const moving = mount(false);
    store.set({ erisThreads: [thread()] });
    clock.advance(16);
    const first = penCalls;
    clock.advance(160);
    expect(penCalls, "rich and moving: drawn again each frame").toBeGreaterThan(first);
    moving();

    const still = mount(true);
    store.set({ erisThreads: [thread({ calls: 2 })] });
    clock.advance(16);
    const once = penCalls;
    clock.advance(1000);
    expect(penCalls, "reduced: nothing drawn again until something changes").toBe(once);
    still();
  });

  it("stands a line's chip where it stays at once, with no ride back", () => {
    const end = mount(true);
    store.set({ erisThreads: [thread({ phase: "faded", level: 0.4, gist: "3 events" })] });
    clock.advance(16);
    const chip = shell.querySelector<HTMLElement>(".eris-thread-chip");
    expect(chip?.textContent).toBe("3 events");
    const x = () => Number(chip?.style.transform.match(/translate\(([-\d.]+)px/)?.[1]);
    const stands = x();
    clock.advance(RIDE_MS);
    expect(x()).toBe(stands);
    end();
  });
});
