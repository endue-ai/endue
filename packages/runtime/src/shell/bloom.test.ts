// @vitest-environment jsdom
/**
 * Acceptance tests of ADR 0832: the desk opens from Eris's island. A press on her over another app
 * (the shell's act `open`, with where she stood in this page) sends each part of the desk's chrome
 * out from there, the nearest first; with no place named it is the top centre of the page; a part
 * out of sight past an edge stays there; each part is let go when its motion ends, and all of them
 * after a while when none ran; reduced motion marks nothing; other acts open nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HudAct, HudHost } from "../eris/hud";
import { BLOOM, bloom, LET_GO_MS, mountBloom } from "./bloom";

const HTML = `
  <div class="layer" data-layer="system">
    <nav class="modes"></nav>
    <nav class="desktops"></nav>
    <aside class="sidebar"></aside>
  </div>
  <div class="eris"></div>
  <aside class="rail"></aside>
  <footer class="bottom"><div class="composer"></div></footer>
  <div class="surfaces"><section class="surface"></section></div>`;

/** Where each part rests in a 1024×768 app (jsdom lays nothing out). */
const BOXES: Record<string, [x: number, y: number, w: number, h: number]> = {
  modes: [24, 24, 100, 80],
  desktops: [760, 20, 240, 40],
  sidebar: [24, 200, 56, 220],
  eris: [448, 40, 128, 138],
  rail: [944, 223, 56, 322],
  composer: [420, 700, 184, 48],
};

describe("the desk opening from Eris's island (ADR 0832)", () => {
  let root: HTMLDivElement;
  const part = (name: string) => root.querySelector<HTMLElement>(`.${name}`) as HTMLElement;
  const marked = () => Object.keys(BOXES).filter((name) => part(name).dataset.bloom !== undefined);
  const order = () =>
    marked().sort(
      (a, b) =>
        Number(part(a).style.getPropertyValue("--bloom-n")) -
        Number(part(b).style.getPropertyValue("--bloom-n")),
    );
  const ends = (name: string, animationName = BLOOM) => {
    const event = new Event("animationend", { bubbles: true });
    Object.assign(event, { animationName });
    part(name).dispatchEvent(event);
  };

  beforeEach(() => {
    vi.useFakeTimers();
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

  it("sends every part of the chrome out from where she stood, the nearest first", () => {
    bloom(root, { x: 512, y: 20 });
    expect(marked().sort()).toEqual(Object.keys(BOXES).sort());
    // Eris herself is nearest the island at the top centre; the talk pill at the bottom is last.
    expect(order()).toEqual(["eris", "desktops", "modes", "sidebar", "rail", "composer"]);
    // From the part's own centre to her: the rail's centre is (972, 384).
    expect(part("rail").style.getPropertyValue("--bloom-x")).toBe("-460px");
    expect(part("rail").style.getPropertyValue("--bloom-y")).toBe("-364px");
    // A window is the compositor's: nothing of it is marked.
    expect(root.querySelector<HTMLElement>(".surface")?.dataset.bloom).toBeUndefined();
  });

  it("opens from the top centre of the page when no place is named", () => {
    bloom(root);
    // The talk pill's centre is (512, 724), right under the top centre of a 1024 wide page.
    expect(part("composer").style.getPropertyValue("--bloom-x")).toBe("0px");
    expect(part("composer").style.getPropertyValue("--bloom-y")).toBe("-724px");
    bloom(root, { x: Number.NaN, y: 3 });
    expect(part("composer").style.getPropertyValue("--bloom-x")).toBe("0px");
  });

  it("leaves a part out of sight past an edge where it is", () => {
    part("rail").classList.add("is-out");
    bloom(root, { x: 512, y: 20 });
    expect(marked()).not.toContain("rail");
    expect(marked()).toContain("sidebar");
  });

  it("lets each part go when its own motion ends", () => {
    bloom(root, { x: 512, y: 20 });
    ends("rail", "some-other-motion");
    expect(marked()).toContain("rail");
    ends("rail");
    expect(marked()).not.toContain("rail");
    expect(part("rail").style.getPropertyValue("--bloom-x")).toBe("");
    expect(part("rail").style.getPropertyValue("--bloom-n")).toBe("");
    expect(marked()).toContain("eris");
  });

  it("lets every part go after a while when no motion ran", () => {
    bloom(root, { x: 512, y: 20 });
    vi.advanceTimersByTime(LET_GO_MS - 1);
    expect(marked()).not.toEqual([]);
    vi.advanceTimersByTime(1);
    expect(marked()).toEqual([]);
  });

  describe("on the desk", () => {
    let press: (act: HudAct) => void;
    let stopped = 0;
    const host = (): HudHost => ({
      show: () => {},
      reset: () => {},
      acts: (listener) => {
        press = listener;
        return () => {
          stopped++;
        };
      },
    });

    it("opens on her press and on nothing else she is told", () => {
      const off = mountBloom(root, host(), () => false);
      press({ act: "close" });
      press({ act: "pick", n: 1 });
      press({ act: "unmark" });
      expect(marked()).toEqual([]);
      press({ act: "open", from: { x: 512, y: 20 } });
      expect(marked()).toHaveLength(Object.keys(BOXES).length);
      // Pressed again before the first ended: it starts again, with nothing left over.
      press({ act: "open" });
      expect(part("composer").style.getPropertyValue("--bloom-x")).toBe("0px");
      off();
      expect(marked()).toEqual([]);
      expect(stopped).toBe(1);
    });

    it("marks nothing under reduced motion, and nothing without a HUD", () => {
      mountBloom(root, host(), () => true);
      press({ act: "open", from: { x: 512, y: 20 } });
      expect(marked()).toEqual([]);
      expect(() => mountBloom(root, undefined, () => false)()).not.toThrow();
    });
  });
});
