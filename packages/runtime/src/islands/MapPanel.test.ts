// @vitest-environment jsdom
// The map of her work's islands on the desk (ADR 0804): a panel with the person's own work and
// every island, opened by its button and its command; choosing one goes there.
import { afterEach, describe, expect, it } from "vitest";
import { Attention } from "../attention/state";
import { panOf } from "../shell/Pan";
import { islandDesk, row, task } from "./fixtures";
import { mountIslandCards } from "./Islands";
import { fitted, MAP } from "./MapPanel";
import { panFor } from "./place";

async function desk() {
  const d = await islandDesk();
  const root = document.createElement("div");
  root.className = "shell";
  const layer = document.createElement("div");
  layer.className = "layer layer-mode";
  root.append(layer);
  document.body.append(root);
  const attention = new Attention();
  const end = mountIslandCards(root, layer, { ...d.ctx, attention });
  const press = async (el: Element | null | undefined) => {
    if (!el) throw new Error("nothing to press");
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await d.settle();
  };
  const key = (name: string) =>
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true }),
    );
  const panel = () => root.querySelector<HTMLElement>(".islands-map .islands-map-panel");
  const tiles = () => [...root.querySelectorAll<HTMLElement>(".island-tile")];
  /** Two islands: the browser's at work, the mail's waiting for the person. */
  const two = async () => {
    d.tasks(task(1, [row("browser")]), task(2, [row("mail", "needs")], { state: "waiting" }));
    await d.open("browser");
    await d.settle();
    await d.open("mail");
    await d.settle();
  };
  return { ...d, root, attention, end, press, key, panel, tiles, two };
}

afterEach(() => document.body.replaceChildren());

describe("a tile's region", () => {
  it("is drawn as large as fits in the tile's box, in the middle", () => {
    const box = { w: 1288, h: 716 };
    expect(fitted({ x: 0, y: 0, ...box }, box)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    // Narrower than the box: full height, margins left and right.
    const narrow = fitted({ x: 9, y: 9, w: 358, h: 716 }, box);
    expect(narrow.h).toBe(1);
    expect(narrow.w).toBeCloseTo(358 / 1288);
    expect(narrow.x).toBeCloseTo((1 - 358 / 1288) / 2);
    // Flatter: full width, margins above and below.
    const flat = fitted({ x: 0, y: 0, w: 2576, h: 716 }, box);
    expect(flat.w).toBe(1);
    expect(flat.h).toBeCloseTo(0.5);
    expect(flat.y).toBeCloseTo(0.25);
  });
});

describe("the map of the islands on the desk", () => {
  it("has no button while there is no island, and one over the cards once there is", async () => {
    const d = await desk();
    expect(d.root.querySelector(".island-map-button")).toBeNull();
    d.tasks(task(1, [row("browser")]));
    await d.open("browser");
    await d.settle();
    const button = d.root.querySelector<HTMLElement>(".island-map-button");
    expect(button?.title).toBe("Show the map of the islands");
    expect(button?.getAttribute("aria-label")).toBe("Show the map of the islands");
    expect(button?.textContent).toBe("");
    // Over the cards at the edge of the app.
    const edge = d.root.querySelector(".islands-edge");
    expect(edge?.firstElementChild?.className).toBe("island-bar");
    expect(button?.parentElement).toBe(edge?.firstElementChild);
    expect(edge?.children[1]?.querySelector(".island-card")).not.toBeNull();
    d.end();
  });

  it("opens on its button with the person's work and every island, the keys on where they are", async () => {
    const d = await desk();
    await d.two();
    await d.press(d.root.querySelector(".island-map-button"));
    expect(d.store.get().popover).toBe("islands-map");
    const panel = d.panel();
    expect(panel?.getAttribute("role")).toBe("dialog");
    expect(panel?.querySelector(".dialog-title")?.textContent).toBe("Work map");
    const tiles = d.tiles();
    expect(tiles.map((t) => t.dataset.tile)).toEqual(["home", "1", "2"]);
    expect(tiles.map((t) => t.getAttribute("aria-label"))).toEqual([
      "My work, Windows: 1, you are here",
      "Work island 1: request 1, Working, Windows: 1",
      "Work island 2: request 2, Waiting for you, Windows: 1",
    ]);
    expect(tiles.map((t) => t.querySelector(".island-tile-meta")?.textContent)).toEqual([
      "Windows: 1",
      "No. 1 · Working · Windows: 1",
      "No. 2 · Waiting for you · Windows: 1",
    ]);
    expect(tiles.map((t) => t.getAttribute("aria-current"))).toEqual(["true", null, null]);
    expect(tiles.map((t) => t.dataset.status)).toEqual([undefined, "running", "waiting"]);
    // Each drawn small with its windows.
    expect(
      tiles.map((t) =>
        [...t.querySelectorAll<HTMLElement>(".desk-map-window")].map((w) => w.dataset.window),
      ),
    ).toEqual([["notes"], ["browser"], ["mail"]]);
    expect(document.activeElement).toBe(tiles[0]);
    d.end();
    expect(d.root.querySelector(".islands-map")).toBeNull();
  });

  it("goes to the island chosen and closes; the arrow keys move between them", async () => {
    const d = await desk();
    await d.two();
    await d.press(d.root.querySelector(".island-map-button"));
    d.key("ArrowRight");
    d.key("ArrowRight");
    d.key("ArrowRight");
    expect(document.activeElement).toBe(d.tiles()[2]);
    d.key("ArrowLeft");
    expect(document.activeElement).toBe(d.tiles()[1]);
    await d.press(d.tiles()[1]);
    expect(d.panel()).toBeNull();
    expect(d.store.get().popover).toBeNull();
    const place = d.store.get().islands.places[1];
    if (!place) throw new Error("no island");
    expect(panOf(d.store.get())).toEqual(panFor(place));
    expect(d.store.get().islands.away?.line).toBe(1);
    // From there the map marks the island, and "My work" goes back.
    await d.press(d.root.querySelector(".island-map-button"));
    expect(d.tiles().map((t) => t.getAttribute("aria-current"))).toEqual([null, "true", null]);
    await d.press(d.tiles()[0]);
    expect(panOf(d.store.get())).toEqual({ x: 0, y: 0 });
    expect(d.store.get().islands.away).toBeNull();
    d.end();
  });

  it("stands with the way back in the island's column while the person is there", async () => {
    const d = await desk();
    await d.two();
    await d.press(d.root.querySelector('.island-card[data-line="1"] .island-title'));
    const dock = d.root.querySelector('.island-card[data-line="1"]')?.parentElement;
    const bar = dock?.firstElementChild;
    expect(bar?.className).toBe("island-bar");
    expect([...(bar?.children ?? [])].map((b) => b.className.split(" ").at(-1))).toEqual([
      "island-home",
      "island-map-button",
    ]);
    d.end();
  });

  it("closes on Esc and on a press outside, and opens an island with no window in the task panel", async () => {
    const d = await desk();
    d.tasks(task(1, [row("agent:claude", "needs", { kind: "agent" })], { state: "waiting" }));
    await d.settle();
    await d.commands.run(MAP);
    expect(d.panel()).not.toBeNull();
    d.key("Escape");
    expect(d.panel()).toBeNull();
    await d.commands.run(MAP);
    await d.press(d.root.querySelector(".islands-map"));
    expect(d.panel()).toBeNull();
    await d.commands.run(MAP);
    expect(d.tiles()[1]?.querySelector(".island-tile-meta")?.textContent).toBe(
      "No. 1 · Waiting for you · no window",
    );
    await d.press(d.tiles()[1]);
    expect(d.store.get().taskPanel).toBe(true);
    expect(d.store.get().erisThreadPicked?.task).toBe(1);
    d.end();
  });

  it("answers the islands to whoever runs its command, and says why it stays closed", async () => {
    const d = await desk();
    await expect(d.commands.run(MAP)).rejects.toThrow("There is no work island yet");
    await d.two();
    expect(await d.commands.run(MAP)).toEqual({
      islands: [
        { island: 2, title: "request 2", status: "waiting" },
        { island: 1, title: "request 1", status: "running" },
      ],
    });
    expect(d.panel()).not.toBeNull();
    // Sharing the screen closes it, and keeps it closed.
    d.attention.take({ ...d.attention.now(), hud: false });
    expect(d.panel()).toBeNull();
    await expect(d.commands.run(MAP)).rejects.toThrow(
      "The map stays closed while the screen is shared",
    );
    d.end();
  });
});
