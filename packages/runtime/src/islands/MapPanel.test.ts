// @vitest-environment jsdom
// The work map (ADR 0804, ADR 0969): a panel with the person's own work and every island, opened by
// its command and by the button that is first on the agent bar; choosing one goes there.
import { afterEach, describe, expect, it } from "vitest";
import { Attention } from "../attention/state";
import { panOf } from "../shell/Pan";
import { mountSideBar } from "../shell/SideBar";
import { helper, islandDesk, row, task } from "./fixtures";
import { mountIslandCards } from "./Islands";
import { fitted, MAP } from "./MapPanel";
import { LINGER_MS } from "./model";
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
  const ctx = { ...d.ctx, attention };
  const offs = [mountIslandCards(root, layer, ctx), mountSideBar(root, ctx)];
  const end = () => {
    for (const off of offs) off();
  };
  /** The map's button, first on the agent bar. */
  const button = () => root.querySelector<HTMLElement>(".sidebar .bar-map");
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
  return { ...d, root, attention, end, button, press, key, panel, tiles, two };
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
  it("has its button first on the agent bar, with or without an island, and none over the cards", async () => {
    const d = await desk();
    const first = () => d.root.querySelector(".sidebar button");
    expect(first()).toBe(d.button());
    expect(d.button()?.getAttribute("aria-label")).toBe("Show the work map");
    expect(d.button()?.getAttribute("aria-haspopup")).toBe("dialog");
    // The word a new desk's first week shows under it.
    expect(d.button()?.nextElementSibling?.textContent).toBe("Work map");
    expect(d.root.querySelector(".sidebar .bar-group")?.nextElementSibling?.className).toBe(
      "bar-divider",
    );
    await d.two();
    expect(first()).toBe(d.button());
    expect(d.button()?.textContent).toBe("");
    // Over the cards stands her tasks button alone (ADR 0904).
    expect(
      [...(d.root.querySelector(".island-bar")?.children ?? [])].map((b) => b.className),
    ).toEqual(["btn btn-outline btn-xs island-tasks"]);
    d.end();
  });

  it("goes with the islands: off in Settings, the bar has no button; on again, it is back", async () => {
    const d = await desk();
    d.settings.set("desk.islands.on", false);
    expect(d.button()).toBeNull();
    expect(d.root.querySelector(".sidebar [data-map]")).toBeNull();
    d.settings.set("desk.islands.on", true);
    expect(d.button()).not.toBeNull();
    d.end();
  });

  it("speaks the desk's language on the bar and in the panel", async () => {
    const d = await desk();
    d.store.set({ lang: "ko" });
    expect(d.button()?.getAttribute("aria-label")).toBe("작업 지도 보기");
    expect(d.button()?.nextElementSibling?.textContent).toBe("작업 지도");
    await d.press(d.button());
    expect(d.panel()?.querySelector(".desk-dialog-title")?.textContent).toBe("작업 지도");
    expect(d.panel()?.querySelector(".islands-map-empty")?.textContent).toBe(
      "아직 맡긴 일이 없어요. Eris에게 일을 맡기면 여기에 보여요.",
    );
    d.end();
  });

  it("opens before any work of hers with the person's own, and says what will show", async () => {
    const d = await desk();
    expect(d.button()?.getAttribute("aria-expanded")).toBe("false");
    await d.press(d.button());
    expect(d.button()?.getAttribute("aria-expanded")).toBe("true");
    expect(d.tiles().map((t) => t.dataset.tile)).toEqual(["home"]);
    expect(document.activeElement).toBe(d.tiles()[0]);
    const empty = () => d.panel()?.querySelector(".islands-map-empty")?.textContent;
    expect(empty()).toBe("No work of Eris’s yet. What you ask her to do shows here.");
    // Her first request comes while it is open: its tile takes the words' place.
    d.tasks(task(1, [row("browser")]));
    await d.open("browser");
    await d.settle();
    expect(d.tiles().map((t) => t.dataset.tile)).toEqual(["home", "1"]);
    expect(empty()).toBeUndefined();
    d.key("Escape");
    expect(d.panel()).toBeNull();
    expect(d.button()?.getAttribute("aria-expanded")).toBe("false");
    d.end();
  });

  it("says in a notice why a press does not open it while the screen is shared", async () => {
    const d = await desk();
    d.attention.take({ ...d.attention.now(), hud: false });
    await d.press(d.button());
    expect(d.panel()).toBeNull();
    expect(d.notices.map((n) => [n.level, n.body])).toEqual([
      ["error", "The map stays closed while the screen is shared"],
    ]);
    d.end();
  });

  it("opens on its button with the person's work and every island, the keys on where they are", async () => {
    const d = await desk();
    await d.two();
    await d.press(d.button());
    expect(d.store.get().popover).toBe("islands-map");
    const panel = d.panel();
    expect(panel?.getAttribute("role")).toBe("dialog");
    expect(panel?.querySelector(".desk-dialog-title")?.textContent).toBe("Work map");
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
    await d.press(d.button());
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
    await d.press(d.button());
    expect(d.tiles().map((t) => t.getAttribute("aria-current"))).toEqual([null, "true", null]);
    await d.press(d.tiles()[0]);
    expect(panOf(d.store.get())).toEqual({ x: 0, y: 0 });
    expect(d.store.get().islands.away).toBeNull();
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

  it("says where the person is in words on their tile, wherever they go", async () => {
    const d = await desk();
    await d.two();
    await d.press(d.button());
    const here = () =>
      d.tiles().map((t) => t.querySelector(".island-tile-here")?.textContent ?? null);
    expect(here()).toEqual(["You are here", null, null]);
    await d.press(d.tiles()[2]);
    await d.press(d.button());
    expect(here()).toEqual([null, null, "You are here"]);
    d.end();
  });

  it("draws the work an island with no window handed off in its tile, and counts it", async () => {
    const d = await desk();
    d.tasks(task(1, [], { state: "done", endedAt: d.clock.now(), batches: ["b1"] }));
    d.store.set({
      helpers: [
        helper("h1"),
        helper("h2", { name: "Codex", agent: "codex", state: "failed", text: "No network" }),
      ],
    });
    await d.settle();
    await d.commands.run(MAP);
    const tile = d.tiles()[1];
    expect(tile?.querySelectorAll(".desk-map-window")).toHaveLength(0);
    const rows = [...(tile?.querySelectorAll<HTMLElement>(".island-tile-row") ?? [])];
    expect(rows.map((r) => [r.dataset.state, r.textContent])).toEqual([
      ["working", "Claude Code"],
      ["failed", "Codex"],
    ]);
    expect(tile?.querySelector(".island-tile-meta")?.textContent).toBe(
      "No. 1 · Working · Handed: 2 · Failed: 1",
    );
    expect(tile?.getAttribute("aria-label")).toBe(
      "Work island 1: request 1, Working, Handed: 2, Failed: 1",
    );
    // Her plan's progress while it works: how much of the handed work is over.
    const progress = tile?.querySelector<HTMLProgressElement>("progress");
    expect([progress?.max, progress?.value]).toEqual([2, 1]);
    d.end();
  });

  it("keeps what ended under Ended until the person puts it away", async () => {
    const d = await desk();
    d.tasks(task(1, [], { state: "done", endedAt: d.clock.now(), batches: ["b1"] }));
    d.store.set({
      helpers: [
        helper("h1", { state: "done", endedAt: d.clock.now() }),
        helper("h2", { name: "Codex", agent: "codex", state: "failed", text: "No network" }),
      ],
    });
    await d.settle();
    d.clock.advance(LINGER_MS + 1);
    await d.settle();
    // The card at the edge went; the map keeps the island, and its button stays.
    expect(d.root.querySelector(".island-card")).toBeNull();
    await d.press(d.button());
    const ended = d.panel()?.querySelector<HTMLElement>(".islands-map-ended");
    expect(ended?.querySelector(".islands-map-part")?.textContent).toBe("Ended");
    expect(d.tiles().map((t) => [t.dataset.tile, ended?.contains(t) ?? false])).toEqual([
      ["home", false],
      ["1", true],
    ]);
    // No number: a request has it while it runs, and a new one may have it now.
    const tile = d.tiles()[1];
    expect(tile?.querySelector(".island-tile-meta")?.textContent).toBe(
      "Partly failed · Handed: 2 · Failed: 1",
    );
    expect(tile?.getAttribute("aria-label")).toBe("request 1, Partly failed, Handed: 2, Failed: 1");
    expect(tile?.dataset.status).toBe("partial");
    // The arrow keys go on from the work going on to what ended.
    d.key("ArrowRight");
    expect(document.activeElement).toBe(tile);
    d.key("ArrowLeft");
    expect(document.activeElement).toBe(d.tiles()[0]);
    const away = ended?.querySelector<HTMLElement>('[data-act="put-away"]');
    expect(away?.textContent).toBe("Put the ended work away");
    await d.press(away);
    expect(d.store.get().islands.gone).toEqual([1]);
    // With nothing left to list the map closes; its button stays on the bar.
    expect(d.panel()).toBeNull();
    expect(d.button()).not.toBeNull();
    d.end();
  });

  it("answers the islands to whoever runs its command, and says why it stays closed", async () => {
    const d = await desk();
    expect(await d.commands.run(MAP)).toEqual({ islands: [] });
    d.key("Escape");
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
