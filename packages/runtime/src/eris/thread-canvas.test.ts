// @vitest-environment jsdom
// The desk's thread canvas (ADR 0760): each thread of Eris's work from her to the frame of every
// window it ends on, bent round the others, never over a window, with its line as a chip over open
// desk only and none while the screen is shared.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Attention } from "../attention/state";
import { ManualClock } from "../clock";
import { Settings } from "../settings";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { Ticker } from "../shell/ticker";
import { RELAY_MS, STAY_MS } from "./thread-baton";
import { agentEndIn, endsOf, mountThreadCanvas, waysOf, windowBoxes } from "./thread-canvas";
import { chipBox, RIDE_MS } from "./thread-chips";
import { bow } from "./thread-way";
import type { PlacedThread } from "./threads";
import { THREADS_CHIPS, THREADS_INTENSITY, THREADS_SETTINGS } from "./threads-settings";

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

  const mount = (settings?: Settings) =>
    mountThreadCanvas(shell, {
      store,
      ticker: new Ticker(clock),
      reduced: () => false,
      attention,
      ...(settings ? { runtime: { settings } as unknown as ShellCtx["runtime"] } : {}),
    });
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

  it("ends where its window's frame shows, not under a window in front of it (ADR 0775)", () => {
    windowAt("w1", { left: 900, top: 300, width: 400, height: 300 });
    windowAt("w2", { left: 850, top: 250, width: 300, height: 200 });
    const stack = (w1: number, w2: number) =>
      store.set((s) => ({
        wm: {
          ...s.wm,
          front: [
            { id: "w1", rect: { x: 900, y: 300, w: 400, h: 300 }, z: w1 },
            { id: "w2", rect: { x: 850, y: 250, w: 300, h: 200 }, z: w2 },
          ],
        },
      }));
    // w2 behind w1: the frame facing her shows.
    stack(1, 0);
    expect([...windowBoxes(shell, { store }).keys()]).toEqual(["w2", "w1"]);
    const [behind] = waysOf(shell, windowBoxes(shell, { store }), [thread()]);
    expect(behind?.to.x).toBeCloseTo(908, 0);
    expect(behind?.to.y).toBe(300);
    // w2 in front covers that corner: the thread ends on the nearest part that shows.
    stack(0, 1);
    const [front] = waysOf(shell, windowBoxes(shell, { store }), [thread()]);
    const to = front?.to ?? { x: 0, y: 0 };
    const covered = to.x > 840 && to.x < 1160 && to.y > 240 && to.y < 460;
    expect(covered, `${to.x},${to.y}`).toBe(false);
    expect(to.x === 900 || to.x === 1300 || to.y === 300 || to.y === 600).toBe(true);
  });

  it("ends a thread to a window out of sight in an island on the island's card, once (ADR 0800)", () => {
    // Both windows lie in an island a screen to the right: off the screen.
    windowAt("w1", { left: 1700, top: 84, width: 400, height: 300 });
    windowAt("w2", { left: 2112, top: 84, width: 400, height: 300 });
    const s = store.get();
    store.set({ islands: { ...s.islands, owned: { w1: { line: 1 }, w2: { line: 1 } } } });
    const both = thread({ windows: ["w1", "w2"] });
    // jsdom lays nothing out: the shell is as large as the app.
    Object.defineProperty(shell, "clientWidth", { value: 1440 });
    Object.defineProperty(shell, "clientHeight", { value: 900 });
    // No card drawn yet: each way stops just inside the screen's right edge, toward its window.
    const edges = canvasWays(both)?.split(" ") ?? [];
    expect(edges).toHaveLength(2);
    expect(edges.every((w) => w.includes(">1412,"))).toBe(true);
    const card = at(document.createElement("section"), {
      left: 1100,
      top: 84,
      width: 240,
      height: 180,
    });
    card.className = "island-card";
    card.dataset.line = "1";
    shell.append(card);
    const end = mount();
    store.set({ erisThreads: [both] });
    clock.advance(16);
    // One way, to the card's edge that faces her; no chip says a window is off the screen.
    expect(canvas()?.dataset.ways).toBe("1:app:endue.mail>1100,160:faded");
    expect(shell.querySelector(".eris-thread-chip:not([hidden])")).toBeNull();
    end();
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

  it("draws still and faint when calm, nothing round the windows when off, and no chip with chips off (ADR 0767)", () => {
    windowAt("w1", { left: 900, top: 300, width: 400, height: 300 });
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(60);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(18);
    const settings = new Settings();
    settings.setDefaults(THREADS_SETTINGS);
    const end = mount(settings);
    const x = () => Number(chip()?.style.transform.match(/translate\(([-\d.]+)px/)?.[1]);
    const on = (gist: string) => thread({ phase: "on", gist, calls: gist.length });
    store.set({ erisThreads: [on("3 new")] });
    clock.advance(16);
    expect(canvas()?.dataset.intensity).toBe("rich");
    // Calm: a new line stands where it stays at once, no riding back.
    settings.set(THREADS_INTENSITY, "calm");
    store.set({ erisThreads: [on("4 new messages")] });
    clock.advance(16);
    expect(canvas()?.dataset.intensity).toBe("calm");
    expect(canvas()?.dataset.ways).toBe("1:app:endue.mail>908,300:on");
    const stands = x();
    clock.advance(RIDE_MS);
    expect(x()).toBe(stands);
    settings.set(THREADS_CHIPS, false);
    clock.advance(16);
    expect(chip(), "chips off").toBeNull();
    settings.set(THREADS_CHIPS, true);
    clock.advance(16);
    expect(chip()?.textContent).toBe("4 new messages");
    // Off: nothing at all round the windows.
    settings.set(THREADS_INTENSITY, "off");
    clock.advance(16);
    expect(canvas()?.dataset.ways).toBe("");
    expect(canvas()?.dataset.ticks).toBe("0");
    expect(chip()).toBeNull();
    end();
  });

  it("lights the threads of what the panel points at and dims the rest", () => {
    windowAt("w1", { left: 900, top: 300, width: 400, height: 300 });
    windowAt("w2", { left: 100, top: 500, width: 300, height: 200 });
    const end = mount();
    const other = thread({ id: "2:app:endue.notes", task: 2, place: "app:endue.notes" });
    store.set({ erisThreads: [thread(), { ...other, windows: ["w2"] }] });
    clock.advance(16);
    expect(canvas()?.dataset.lit).toBe("");
    store.set({ erisThreadLit: { task: 2 } });
    clock.advance(16);
    expect(canvas()?.dataset.lit).toBe("2:app:endue.notes");
    store.set({ erisThreadLit: { task: 1, place: "app:endue.mail" } });
    clock.advance(16);
    expect(canvas()?.dataset.lit).toBe("1:app:endue.mail");
    // A task with no thread here dims nothing.
    store.set({ erisThreadLit: { task: 7 } });
    clock.advance(16);
    expect(canvas()?.dataset.lit).toBe("");
    end();
  });

  it("opens a thread's step in the panel on a press on it or its chip, not at the end of a drag", () => {
    windowAt("w1", { left: 900, top: 300, width: 400, height: 300 });
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(60);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(18);
    const end = mount();
    store.set({ erisThreads: [thread({ gist: "3 new" })] });
    clock.advance(16);
    const [way] = waysOf(shell, windowBoxes(shell, { store }), [thread()]);
    const mid = bow(way?.from ?? { x: 0, y: 0 }, way?.to ?? { x: 0, y: 0 }, 0.5, way?.bend ?? 0);
    const fire = (type: string, p: { x: number; y: number }, on: Element = shell) =>
      on.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: p.x, clientY: p.y }));
    fire("pointermove", { x: mid.x, y: mid.y + 3 });
    expect(shell.classList.contains("is-over-thread")).toBe(true);
    fire("pointermove", { x: mid.x, y: mid.y + 40 });
    expect(shell.classList.contains("is-over-thread")).toBe(false);
    fire("pointerdown", mid);
    fire("click", mid);
    expect(store.get().taskPanel).toBe(true);
    expect(store.get().erisThreadPicked).toEqual({ task: 1, place: "app:endue.mail", n: 1 });
    // A marquee that ends on the thread opens nothing; nor does a press far from it.
    fire("pointerdown", { x: mid.x - 60, y: mid.y - 60 });
    fire("click", mid);
    fire("pointerdown", { x: 20, y: 880 });
    fire("click", { x: 20, y: 880 });
    expect(store.get().erisThreadPicked?.n).toBe(1);
    const c = chip();
    if (!c) throw new Error("no chip");
    fire("click", mid, c);
    expect(store.get().erisThreadPicked).toEqual({ task: 1, place: "app:endue.mail", n: 2 });
    end();
    expect(shell.classList.contains("is-over-thread")).toBe(false);
  });
});
