// @vitest-environment jsdom
/**
 * Acceptance tests of ADR 0832 and ADR 0846: the desk opens around Eris. A press on her island over
 * another app (the shell's act `open`, with where she was drawn in this page) brings her from
 * there: her seat where the desk keeps one (ADR 0841), as it is, let go when her gold around it has
 * faded; else her figure, growing from the island's size. The rest of the desk's chrome comes out
 * of her, from her centre on the desk, the nearest to her first, wherever she stood before; with
 * her nowhere on the desk it comes from where she stood. With no place named she comes from the
 * top centre of the page; a part out of sight past an edge stays there; a part that is not drawn
 * takes no turn; each part is let go when its motion ends, and all of them after a while when none
 * ran. When it runs (her press alone, not under reduced motion): bloom-mount.test.ts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MOTION } from "@endue-ai/ui/theme";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PARTS } from "./away";
import { BLOOM, bloom, GLOW, HER, LET_GO_MS } from "./bloom";

const HTML = `
  <div class="layer" data-layer="system">
    <nav class="modes"></nav>
    <nav class="desktops"></nav>
    <div class="popover eris-seat"></div>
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

/** Her seat at the top centre, where the edges keep five places; elsewhere it is not drawn. */
const SEAT: [x: number, y: number, w: number, h: number] = [412, 24, 200, 30];

describe("the desk opening around Eris (ADR 0832, ADR 0846)", () => {
  let root: HTMLDivElement;
  const part = (name: string) => root.querySelector<HTMLElement>(`.${name}`) as HTMLElement;
  const seat = () => part("eris-seat");
  const seated = (box = SEAT) => {
    seat().getBoundingClientRect = () => new DOMRect(...box);
  };
  const n = (name: string) => part(name).style.getPropertyValue("--bloom-n");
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

  const from = (name: string) =>
    ["--bloom-x", "--bloom-y"].map((axis) => part(name).style.getPropertyValue(axis));

  it("brings her figure from where she stood and sends the rest out of her, the nearest first", () => {
    bloom(root, { x: 512, y: 20 });
    expect(marked().sort()).toEqual(Object.keys(BOXES).sort());
    // She arrives first, from her own centre (512, 109) to where she stood, as herself.
    expect(part("eris").dataset.bloom).toBe("her");
    expect(n("eris")).toBe("0");
    expect(from("eris")).toEqual(["0px", "-89px"]);
    // The rest is born at her centre on the desk: the rail's own is (972, 384).
    expect(from("rail")).toEqual(["-460px", "-275px"]);
    expect(part("rail").dataset.bloom).toBe("out");
    // The nearest to her first; the talk pill at the bottom is last.
    expect(order()).toEqual(["eris", "desktops", "modes", "sidebar", "rail", "composer"]);
    // A window is the compositor's: nothing of it is marked.
    expect(root.querySelector<HTMLElement>(".surface")?.dataset.bloom).toBeUndefined();
  });

  it("opens the rest around her wherever she stood over the other app", () => {
    // The island on another display to the left, far below, right on her: the rest starts at her
    // centre on the desk each time, and only she comes from that place.
    const around = [];
    for (const at of [
      { x: -900, y: 20 },
      { x: 512, y: 5000 },
      { x: 512, y: 109 },
    ]) {
      bloom(root, at)();
      bloom(root, at);
      around.push(["rail", "composer", "modes"].map(from));
    }
    expect(around[1]).toEqual(around[0]);
    expect(around[2]).toEqual(around[0]);
    // Pressed right where she arrives, she has no way to go.
    expect(from("eris")).toEqual(["0px", "0px"]);
    expect(order()[0]).toBe("eris");
  });

  it("follows her figure to where the person put it", () => {
    // Dragged to the bottom right corner: the parts come out of her there, the rail first now.
    part("eris").getBoundingClientRect = () => new DOMRect(860, 600, 128, 138);
    bloom(root, { x: 512, y: 20 });
    expect(from("eris")).toEqual(["-412px", "-649px"]);
    expect(from("rail")).toEqual(["-48px", "285px"]);
    expect(order()).toEqual(["eris", "rail", "composer", "desktops", "sidebar", "modes"]);
  });

  it("comes from where she stood when she is nowhere on the desk", () => {
    // Her figure past an edge while a window fills the app, and no seat: nothing arrives, and the
    // chrome comes from her place over the other app, the nearest to it first, without waiting.
    part("eris").classList.add("is-out");
    bloom(root, { x: 512, y: 20 });
    expect(marked()).not.toContain("eris");
    expect(from("rail")).toEqual(["-460px", "-364px"]);
    expect(part("rail").dataset.bloom).toBe("");
    expect(order()).toEqual(["desktops", "modes", "sidebar", "rail", "composer"]);
    expect(n("desktops")).toBe("0");
    // Not drawn at all is the same.
    part("eris").classList.remove("is-out");
    part("eris").getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
    bloom(root, { x: 512, y: 20 })();
    bloom(root, { x: 512, y: 20 });
    expect(part("rail").dataset.bloom).toBe("");
  });

  it("opens from the top centre of the page when no place is named", () => {
    bloom(root);
    // Her centre is (512, 109), right under the top centre of a 1024 wide page.
    expect(from("eris")).toEqual(["0px", "-109px"]);
    bloom(root, { x: Number.NaN, y: 3 });
    expect(from("eris")).toEqual(["0px", "-109px"]);
    bloom(root, { x: 3 });
    expect(from("eris")).toEqual(["0px", "-109px"]);
    // The talk pill comes out of her all the same: its centre is (512, 724).
    expect(from("composer")).toEqual(["0px", "-615px"]);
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

  it("lets her figure go when its own motion ends, not at the end of another's", () => {
    bloom(root, { x: 512, y: 20 });
    ends("eris", BLOOM);
    ends("eris", GLOW);
    expect(part("eris").dataset.bloom).toBe("her");
    ends("eris", HER);
    expect(part("eris").dataset.bloom).toBeUndefined();
    expect(from("eris")).toEqual(["", ""]);
    // An end that bubbles up from inside a part is not the part's own.
    const inner = part("rail").appendChild(document.createElement("i"));
    const event = new Event("animationend", { bubbles: true });
    Object.assign(event, { animationName: BLOOM });
    inner.dispatchEvent(event);
    expect(marked()).toContain("rail");
  });

  it("lets every part go after a while when no motion ran", () => {
    bloom(root, { x: 512, y: 20 });
    vi.advanceTimersByTime(LET_GO_MS - 1);
    expect(marked()).not.toEqual([]);
    vi.advanceTimersByTime(1);
    expect(marked()).toEqual([]);
  });

  describe("where the desk keeps a seat for her (ADR 0841)", () => {
    it("is not part of it while the seat is not drawn", () => {
      bloom(root, { x: 512, y: 20 });
      expect(seat().dataset.bloom).toBeUndefined();
      expect(seat().style.getPropertyValue("--bloom-x")).toBe("");
      // Her figure is what arrives then, and the rest comes out of it.
      expect(order()).toEqual(["eris", "desktops", "modes", "sidebar", "rail", "composer"]);
      expect(n("eris")).toBe("0");
      expect(part("eris").dataset.bloom).toBe("her");
    });

    it("gives no turn to the parts that stepped aside for her seat", () => {
      seated();
      // With five places the rail is not drawn (`edges.css`): no box, as jsdom draws the seat here.
      part("rail").getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
      bloom(root, { x: 512, y: 20 });
      expect(marked()).not.toContain("rail");
      expect(part("rail").style.getPropertyValue("--bloom-n")).toBe("");
      // The turns have no hole where it stood: her seat, then the five that are drawn.
      expect(["eris-seat", ...order()].map(n)).toEqual(["0", "1", "2", "3", "4", "5"]);
      // A part drawn as a line (no height, some width) still has a place.
      part("rail").getBoundingClientRect = () => new DOMRect(944, 223, 56, 0);
      bloom(root, { x: 512, y: 20 });
      expect(marked()).toContain("rail");
    });

    it("comes from its own centre however long her sentence makes it", () => {
      // "Codex 및 Claude Code 일하는 중 · 3개 중 1개 끝남" at its widest, one word at rest, and
      // an odd width, whose half pixel is rounded.
      for (const [box, x] of [
        [[302, 24, 420, 30], "-112px"],
        [[472, 24, 80, 30], "-112px"],
        [[472, 24, 83, 30], "-113px"],
      ] as const) {
        seated([...box]);
        bloom(root, { x: 400, y: 39 })();
        bloom(root, { x: 400, y: 39 });
        expect(seat().style.getPropertyValue("--bloom-x")).toBe(x);
        expect(seat().style.getPropertyValue("--bloom-y")).toBe("0px");
      }
    });

    it("brings her seat from where she stood, first and as her seat", () => {
      seated();
      // She stood far from the seat, over another display to the left: still the first to move.
      bloom(root, { x: -300, y: 500 });
      expect(seat().dataset.bloom).toBe("seat");
      expect(n("eris-seat")).toBe("0");
      // From the seat's own centre (512, 39) to her.
      expect(seat().style.getPropertyValue("--bloom-x")).toBe("-812px");
      expect(seat().style.getPropertyValue("--bloom-y")).toBe("461px");
      // The rest comes out of the seat, the nearest to it first, wherever she stood: her figure
      // right under it at (512, 109) before the talk pill at (512, 724).
      expect(order()).toEqual(["eris", "desktops", "modes", "sidebar", "rail", "composer"]);
      expect(n("eris")).toBe("1");
      // The rail's own centre is (972, 384).
      expect(from("rail")).toEqual(["-460px", "-345px"]);
      expect(part("rail").dataset.bloom).toBe("out");
    });

    it("is her, not her figure, where the desk draws both", () => {
      seated();
      const end = bloom(root, { x: 512, y: 20 });
      // One of them arrives; the figure comes out of the seat as the rest does, small and clear.
      expect(seat().dataset.bloom).toBe("seat");
      expect(part("eris").dataset.bloom).toBe("out");
      expect(from("eris")).toEqual(["0px", "-70px"]);
      // Her figure gone past an edge: the seat is still what the rest comes out of.
      end();
      part("eris").classList.add("is-out");
      bloom(root, { x: 512, y: 20 });
      expect(marked()).not.toContain("eris");
      expect(from("rail")).toEqual(["-460px", "-345px"]);
    });

    it("lets the seat go when her gold has faded, not when it has arrived", () => {
      seated();
      bloom(root, { x: 512, y: 20 });
      const ended = (animationName: string) => {
        const event = new Event("animationend", { bubbles: true });
        Object.assign(event, { animationName });
        seat().dispatchEvent(event);
      };
      ended("desk-bloom-seat");
      ended(BLOOM);
      expect(seat().dataset.bloom).toBe("seat");
      ended(GLOW);
      expect(seat().dataset.bloom).toBeUndefined();
      expect(seat().style.getPropertyValue("--bloom-x")).toBe("");
      // The others are still on their own way.
      expect(marked()).toContain("rail");
    });

    it("lets the seat go with the rest when no motion ran, and when it ends early", () => {
      seated();
      const end = bloom(root, { x: 512, y: 20 });
      end();
      expect(seat().dataset.bloom).toBeUndefined();
      bloom(root, { x: 512, y: 20 });
      vi.advanceTimersByTime(LET_GO_MS);
      expect(seat().dataset.bloom).toBeUndefined();
      expect(marked()).toEqual([]);
    });

    it("leaves a seat out of sight past the edge where it is", () => {
      seated();
      seat().classList.add("is-out");
      bloom(root, { x: 512, y: 20 });
      expect(seat().dataset.bloom).toBeUndefined();
      expect(n("eris")).toBe("0");
    });

    it("draws what the code waits for, done before a part is let go under every motion", () => {
      const css = readFileSync(join(import.meta.dirname, "bloom.css"), "utf8");
      for (const name of [BLOOM, GLOW]) expect(css).toContain(`@keyframes ${name} {`);
      // Her seat's own rule: its last motion is her gold, a whole number of slow motions long.
      const rule = /\[data-bloom="seat"\] \{([^}]*)\}/.exec(css)?.[1] ?? "";
      const last = rule.split(",").at(-1) ?? "";
      expect(last).toContain(GLOW);
      const times = Number(/calc\(var\(--motion-slow\) \* (\d+)\)/.exec(last)?.[1]);
      expect(times).toBeGreaterThan(1);
      // Every part's delay is its number among the parts, a sixth of the fast motion each; what
      // comes out of her waits one fast motion more, until she is nearly there.
      expect(css).toContain("animation-delay: calc(var(--bloom-n, 0) * var(--motion-fast) / 6);");
      const out = /\[data-bloom="out"\] \{([^}]*)\}/.exec(css)?.[1] ?? "";
      expect(out).toContain(
        "animation-delay: calc(var(--motion-fast) + var(--bloom-n, 0) * var(--motion-fast) / 6);",
      );
      // Her figure's own motion: in sight all the way, from the island's size.
      expect(css).toContain(`@keyframes ${HER} {`);
      const her = /\[data-bloom="her"\] \{([^}]*)\}/.exec(css)?.[1] ?? "";
      expect(her).toContain(`${HER} var(--motion-slow)`);
      const grows = new RegExp(`@keyframes ${HER} \\{\\s*from \\{([^}]*)\\}`).exec(css)?.[1] ?? "";
      expect(grows).toContain("scale:");
      expect(grows).not.toContain("opacity");
      // The last of every part the desk can have, under each motion a theme can choose.
      for (const [personality, motion] of Object.entries(MOTION)) {
        const ms = (token: string) => Number.parseInt(motion[token] ?? "", 10);
        const [slow, fast] = [ms("motionSlow"), ms("motionFast")];
        expect(slow * times, personality).toBeLessThan(LET_GO_MS);
        const last = fast + ((PARTS.length - 1) * fast) / 6 + slow;
        expect(last, personality).toBeLessThan(LET_GO_MS);
      }
    });
  });
});
