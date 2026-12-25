// @vitest-environment jsdom
/**
 * Acceptance tests of ADR 0832 and ADR 0846: when the desk opens around Eris. On her press on the
 * island (the shell's act `open`) and on nothing else she is told; pressed again before it ended,
 * it starts again from her new place with nothing left over; reduced motion marks nothing, her
 * seat included; a seat that went away meanwhile is left alone; a desk without her HUD opens
 * nothing; taken off, it ends what runs and hears no more. How it moves: bloom.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HudAct, HudHost } from "../eris/hud";
import { mountBloom } from "./bloom";

const HTML = `
  <div class="layer" data-layer="system">
    <nav class="desktops"></nav>
    <div class="popover eris-seat"></div>
  </div>
  <div class="eris"></div>
  <aside class="rail"></aside>
  <footer class="bottom"><div class="composer"></div></footer>`;

/** Where each part rests in a 1024×768 app (jsdom lays nothing out); the seat is not drawn. */
const BOXES: Record<string, [x: number, y: number, w: number, h: number]> = {
  desktops: [760, 20, 240, 40],
  eris: [448, 40, 128, 138],
  rail: [944, 223, 56, 322],
  composer: [420, 700, 184, 48],
};

describe("when the desk opens around Eris (ADR 0832, ADR 0846)", () => {
  let root: HTMLDivElement;
  let press: (act: HudAct) => void;
  let stopped = 0;
  const part = (name: string) => root.querySelector<HTMLElement>(`.${name}`) as HTMLElement;
  const seat = () => part("eris-seat");
  const seated = (box: [number, number, number, number] = [412, 24, 200, 30]) => {
    seat().getBoundingClientRect = () => new DOMRect(...box);
  };
  const from = (name: string) =>
    ["--bloom-x", "--bloom-y"].map((axis) => part(name).style.getPropertyValue(axis));
  const marked = () =>
    [...Object.keys(BOXES), "eris-seat"].filter((name) => part(name).dataset.bloom !== undefined);
  const host = (): HudHost => ({
    show: () => {},
    acts: (listener) => {
      press = listener;
      return () => {
        stopped++;
      };
    },
  });

  beforeEach(() => {
    vi.useFakeTimers();
    stopped = 0;
    root = document.createElement("div");
    root.className = "shell";
    root.innerHTML = HTML;
    document.body.append(root);
    for (const [name, [x, y, w, h]] of Object.entries(BOXES)) {
      part(name).getBoundingClientRect = () => new DOMRect(x, y, w, h);
    }
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 });
  });

  afterEach(() => {
    root.remove();
    vi.useRealTimers();
  });

  it("opens on her press and on nothing else she is told", () => {
    const off = mountBloom(root, host(), () => false);
    press({ act: "close" });
    press({ act: "pick", n: 1 });
    press({ act: "unmark" });
    expect(marked()).toEqual([]);
    press({ act: "open", from: { x: 512, y: 20 } });
    expect(marked()).toHaveLength(Object.keys(BOXES).length);
    // Pressed again before the first ended, with no place named: it starts again from the top
    // centre, with nothing left over.
    press({ act: "open" });
    expect(from("eris")).toEqual(["0px", "-109px"]);
    expect(marked()).toHaveLength(Object.keys(BOXES).length);
    off();
    expect(marked()).toEqual([]);
    expect(stopped).toBe(1);
  });

  it("starts again from her new place when she is pressed again before it ended", () => {
    seated();
    const off = mountBloom(root, host(), () => false);
    press({ act: "open", from: { x: 512, y: 20 } });
    expect(from("eris-seat")).toEqual(["0px", "-19px"]);
    press({ act: "open", from: { x: 100, y: 300 } });
    expect(seat().dataset.bloom).toBe("seat");
    expect(from("eris-seat")).toEqual(["-412px", "261px"]);
    // The seat went away meanwhile (the edges setting changed): the next press leaves it alone,
    // and her figure is what arrives.
    seated([0, 0, 0, 0]);
    press({ act: "open", from: { x: 512, y: 20 } });
    expect(seat().dataset.bloom).toBeUndefined();
    expect(from("eris-seat")).toEqual(["", ""]);
    expect(part("eris").dataset.bloom).toBe("her");
    off();
  });

  it("presses that come in a row leave one run, the last, to end", () => {
    mountBloom(root, host(), () => false);
    for (let i = 0; i < 20; i++) press({ act: "open", from: { x: i * 50, y: 20 } });
    expect(from("eris")).toEqual(["438px", "-89px"]);
    // Each earlier run ended when the next began: one wait is left, and it lets everything go.
    expect(vi.getTimerCount()).toBe(1);
    vi.runAllTimers();
    expect(marked()).toEqual([]);
  });

  it("marks nothing under reduced motion, her seat included, and nothing without a HUD", () => {
    seated();
    let reduced = true;
    mountBloom(root, host(), () => reduced);
    press({ act: "open", from: { x: 512, y: 20 } });
    expect(marked()).toEqual([]);
    // The setting read at each press: motion back on, the next press opens it.
    reduced = false;
    press({ act: "open", from: { x: 512, y: 20 } });
    expect(seat().dataset.bloom).toBe("seat");
    // Reduced again while it runs: the next press ends what ran and marks nothing.
    reduced = true;
    press({ act: "open", from: { x: 512, y: 20 } });
    expect(marked()).toEqual([]);
    expect(() => mountBloom(root, undefined, () => false)()).not.toThrow();
  });
});
