// @vitest-environment jsdom
// The desk's thread canvas (ADR 0760): each thread of Eris's work from her to the frame of every
// window it ends on, bent round the others, never over a window, with its line as a chip over open
// desk only and none while the screen is shared.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Attention } from "../attention/state";
import { ManualClock } from "../clock";
import { emptyState, Store } from "../shell/state";
import { Ticker } from "../shell/ticker";
import { RELAY_MS, STAY_MS } from "./thread-baton";
import {
  agentEndIn,
  chipBox,
  endsOf,
  mountThreadCanvas,
  RIDE_MS,
  waysOf,
  windowBoxes,
} from "./thread-canvas";
import type { PlacedThread } from "./threads";

const thread = (more: Partial<PlacedThread> = {}): PlacedThread => ({
  id: "1:app:endue.mail",
  task: 1,
  place: "app:endue.mail",
  kind: "app",
  name: "Mail",
  provider: "endue.mail",
  colour: "gold",
  phase: "faded",
  since: 0,
  level: 0.4,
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

describe("the thread canvas", () => {
  let clock: ManualClock;
  let store: Store;
  let shell: HTMLElement;
  let attention: Attention;
  const calls: string[] = [];

  function windowAt(id: string, box: Parameters<typeof at>[1]) {
    const section = at(document.createElement("section"), box);
    section.className = "surface";
    section.dataset.surface = id;
    shell.append(section);
  }

  beforeEach(() => {
    clock = new ManualClock();
    const s = emptyState("en");
    const placed = (id: string) => ({
      id,
      app: "endue.mail",
      x: 0,
      y: 0,
      w: 9,
      h: 9,
      pinned: false,
    });
    store = new Store({
      ...s,
      wm: { ...s.wm, windows: { [s.wm.here]: [placed("w1"), placed("w2")] } },
    });
    shell = at(document.createElement("div"), { left: 0, top: 0, width: 1440, height: 900 });
    shell.className = "shell";
    const body = at(document.createElement("div"), { left: 600, top: 40, width: 128, height: 138 });
    body.className = "eris-body";
    shell.append(body);
    document.body.append(shell);
    attention = new Attention();
    calls.length = 0;
    const pen = new Proxy(
      {},
      {
        get: (_, key) =>
          key === "fillStyle"
            ? ""
            : (...args: unknown[]) => calls.push(`${String(key)}(${args.length})`),
        set: () => true,
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      pen as unknown as CanvasRenderingContext2D,
    );
  });

  afterEach(() => {
    shell.remove();
    vi.restoreAllMocks();
  });

  const mount = () =>
    mountThreadCanvas(shell, { store, ticker: new Ticker(clock), reduced: () => false, attention });
  const canvas = () => shell.querySelector<HTMLCanvasElement>("canvas.eris-threads");
  /** What the canvas says it drew for `one` alone. */
  const canvasWays = (one: PlacedThread) => {
    const end = mount();
    store.set({ erisThreads: [one] });
    clock.advance(16);
    const said = canvas()?.dataset.ways;
    end();
    return said;
  };
  const chip = () => shell.querySelector<HTMLElement>(".eris-thread-chip");

  it("draws a thread from her to the frame that faces her, with every window cut out", () => {
    windowAt("w1", { left: 900, top: 300, width: 400, height: 300 });
    windowAt("w2", { left: 100, top: 500, width: 300, height: 200 });
    const end = mount();
    expect(canvas()?.dataset.ways ?? "").toBe("");
    expect(calls, "nothing to draw, no pen asked for").toEqual([]);
    store.set({ erisThreads: [thread()] });
    clock.advance(16);
    // From her middle (664, 109) to the window's middle: it meets the top edge near the left corner.
    expect(canvas()?.dataset.ways).toBe("1:app:endue.mail>908,300:faded");
    expect(calls).toContain("clip(1)");
    // Each window is cut out: the whole canvas, then a box per window.
    expect(calls.filter((c) => c === "rect(4)")).toHaveLength(3);
    store.set({ erisThreads: [] });
    clock.advance(16);
    expect(canvas()?.dataset.ways).toBe("");
    end();
    expect(canvas()).toBeNull();
  });

  it("marks where her work lies in the window's margin, and keeps what she read before as dots", () => {
    windowAt("w1", { left: 900, top: 300, width: 400, height: 300 });
    const section = shell.querySelector<HTMLElement>('[data-surface="w1"]');
    const pane = at(document.createElement("div"), {
      left: 901,
      top: 336,
      width: 398,
      height: 263,
    });
    pane.className = "pane-body";
    section?.append(pane);
    const end = mount();
    const read = (y: number) => ({ x: 0, y, width: 100, height: 20, kind: "read" as const });
    store.set({ erisThreads: [thread({ phase: "on", focus: { regions: [read(10)] } })] });
    clock.advance(16);
    expect(canvas()?.dataset.ticks).toBe("1");
    expect(calls).toContain("moveTo(2)");
    // Her next answer reads further down: the first region stays as a dot.
    store.set({ erisThreads: [thread({ phase: "on", calls: 2, focus: { regions: [read(80)] } })] });
    clock.advance(16);
    expect(canvas()?.dataset.ticks).toBe("2");
    // While the thread grows out there is nothing to mark yet; once it goes, nothing is kept.
    store.set({ erisThreads: [] });
    clock.advance(16);
    expect(canvas()?.dataset.ticks).toBe("0");
    store.set({ erisThreads: [thread({ phase: "on", calls: 3, focus: { regions: [read(80)] } })] });
    clock.advance(16);
    expect(canvas()?.dataset.ticks, "what she read before went with the thread").toBe("1");
    end();
  });

  it("goes round a window that lies across the way", () => {
    windowAt("w1", { left: 1100, top: 80, width: 300, height: 200 });
    windowAt("w2", { left: 820, top: 20, width: 160, height: 70 });
    const boxes = windowBoxes(shell, { store });
    const [way] = waysOf(shell, boxes, [thread()]);
    expect(way?.bend).toBeLessThan(0);
  });

  it("ends a thread on each window it names that is on screen, and a chip can ride along it", () => {
    const boxes = new Map([["w1", { x: 900, y: 300, w: 400, h: 300 }]]);
    const both = thread({ windows: ["w1", "w9"] });
    expect(endsOf(both, boxes).map((e) => e.id)).toEqual(["w1"]);
    const way = { thread: both, from: { x: 100, y: 100 }, to: { x: 500, y: 100 }, bend: 0 };
    expect(chipBox(way, 0, 40, 10)).toEqual({ x: 80, y: 80, w: 40, h: 10 });
    expect(chipBox(way, 1, 40, 10)).toEqual({ x: 480, y: 80, w: 40, h: 10 });
  });

  it("ends a thread to an agent on its window, else its profile's ring, else its bar row (ADR 0766)", () => {
    windowAt("w1", { left: 900, top: 300, width: 400, height: 300 });
    const float = document.createElement("div");
    float.className = "agent-float";
    float.dataset.view = "local:claude";
    const ring = at(document.createElement("span"), { left: 200, top: 400, width: 44, height: 44 });
    ring.className = "agent-float-anchor";
    float.append(ring);
    const row = at(document.createElement("button"), { left: 0, top: 300, width: 48, height: 40 });
    row.dataset.localAgent = "codex";
    shell.append(float, row);
    const boxes = windowBoxes(shell, { store });
    const agent = agentEndIn(shell, {});
    const handed = (more: Partial<PlacedThread>) =>
      thread({
        id: "1:handed:b1",
        kind: "handed",
        place: "handed:b1",
        view: "local:claude",
        ...more,
      });
    expect(endsOf(handed({}), boxes, agent).map((e) => e.id)).toEqual(["w1"]);
    const floats = handed({ windows: [], on: "float" });
    expect(endsOf(floats, boxes, agent)).toEqual([
      { id: "local:claude", box: { x: 200, y: 400, w: 44, h: 44 }, round: true },
    ]);
    // It stops on the ring that faces her, 22 px from the face's middle.
    const [way] = waysOf(shell, boxes, [floats], agent);
    expect(Math.hypot((way?.to.x ?? 0) - 222, (way?.to.y ?? 0) - 422)).toBeCloseTo(22);
    expect(canvasWays(floats)).toMatch(/^1:handed:b1>\d+,\d+:faded$/);
    const bar = handed({ windows: [], on: "bar", view: "local:codex" });
    expect(endsOf(bar, boxes, agent)).toEqual([
      { id: "local:codex", box: { x: 0, y: 300, w: 48, h: 40 } },
    ]);
    expect(endsOf({ ...bar, view: "local:qwen" }, boxes, agent)).toEqual([]);
    // A profile that is not drawn yet leaves the thread on its bar row.
    expect(endsOf({ ...bar, on: "float" }, boxes, agent).map((e) => e.id)).toEqual(["local:codex"]);
    // A place with no window on screen is left to her spark.
    expect(waysOf(shell, boxes, [thread({ id: "1:app:endue.files", windows: [] })], agent)).toEqual(
      [],
    );
  });

  it("shows a thread's line as a chip that rides back over open desk, never over a window, and none while sharing", () => {
    windowAt("w1", { left: 900, top: 300, width: 400, height: 300 });
    // A window off the way, to the right of where the chip sits.
    windowAt("w2", { left: 1000, top: 200, width: 200, height: 80 });
    const size = (w: number, h: number) => {
      vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(w);
      vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(h);
    };
    size(60, 18);
    const end = mount();
    store.set({ erisThreads: [thread({ gist: "3 new messages" })] });
    clock.advance(16);
    expect(chip()?.textContent).toBe("3 new messages");
    expect(chip()?.hidden).toBe(false);
    // It came out at the window's end and rides back along the thread toward her, then stands.
    const x = () => Number(chip()?.style.transform.match(/translate\(([-\d.]+)px/)?.[1]);
    const came = x();
    clock.advance(RIDE_MS);
    const stands = x();
    expect(stands).toBeLessThan(came - 20);
    clock.advance(RIDE_MS);
    expect(x()).toBe(stands);
    // A chip that would reach over a window hides.
    size(600, 18);
    store.set({ erisThreads: [thread({ gist: "3 new messages", calls: 2 })] });
    clock.advance(16);
    expect(chip()?.hidden).toBe(true);
    // The screen is shared: no chip at all (ADR 0632).
    attention.take({ ...attention.now(), hud: false });
    clock.advance(16);
    expect(chip()).toBeNull();
    end();
  });

  it("passes a baton in its own chip, in her colour or amber while held, in place of the line", () => {
    windowAt("w1", { left: 900, top: 300, width: 400, height: 300 });
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(60);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(18);
    const end = mount();
    const carries = (baton: "held" | "out") =>
      thread({ colour: "blue", phase: "on", gist: "Editing a.ts", baton, relay: "Baton · Codex" });
    store.set({ erisThreads: [carries("held")] });
    clock.advance(16);
    const chips = () => [...shell.querySelectorAll<HTMLElement>(".eris-thread-chip")];
    expect(chips().map((c) => [c.textContent, c.dataset.baton, c.dataset.colour])).toEqual([
      ["Baton · Codex", "held", "amber"],
    ]);
    store.set({ erisThreads: [carries("out")] });
    clock.advance(16);
    expect(chips().map((c) => [c.dataset.baton, c.dataset.colour])).toEqual([["out", "gold"]]);
    // Once it has stayed at the agent's end, the thread's line comes back.
    clock.advance(RELAY_MS + STAY_MS);
    clock.advance(16);
    expect(chips().map((c) => c.textContent)).toEqual(["Editing a.ts"]);
    end();
  });
});
