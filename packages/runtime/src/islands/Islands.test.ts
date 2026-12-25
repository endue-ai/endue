// @vitest-environment jsdom
// Her work's islands on the desk (ADR 0800): a card per island at the edge of the app, in the
// island's own column once the person is there, the way back, and nothing while sharing.
import { afterEach, describe, expect, it } from "vitest";
import { Attention } from "../attention/state";
import { watchClosed } from "../eris-context/closed";
import { panOf } from "../shell/Pan";
import { helper, islandDesk, row, task } from "./fixtures";
import { mountIslandCards } from "./Islands";
import { GAP, panFor } from "./place";
import { ISLANDS_CLOSING } from "./settings";
import { DONE_WITH_MS } from "./spare";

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
  const card = (line = 1) =>
    root.querySelector<HTMLElement>(`.island-card[data-line="${line}"]`) ?? undefined;
  const press = async (el: Element | null | undefined) => {
    if (!el) throw new Error("nothing to press");
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await d.settle();
  };
  return { ...d, root, layer, attention, end, card, press };
}

afterEach(() => document.body.replaceChildren());

describe("the islands on the desk", () => {
  it("shows a card at the edge for an island out of sight, and frames its region under the windows", async () => {
    const d = await desk();
    expect(d.card()).toBeUndefined();
    d.tasks(task(1, [row("browser", "working", { title: "Open the pricing page" })]));
    await d.open("browser");
    await d.settle();
    const card = d.card();
    expect(card?.dataset.dock).toBe("edge");
    expect(card?.dataset.status).toBe("running");
    expect(card?.getAttribute("aria-label")).toBe("Work island 1: request 1");
    expect(card?.closest(".islands-edge")).not.toBeNull();
    expect(card?.querySelector(".island-title")?.textContent).toBe("request 1");
    expect(card?.querySelector(".island-meta")?.textContent).toBe("No. 1 · Windows: 1");
    expect([...(card?.querySelectorAll(".island-row") ?? [])].map((r) => r.textContent)).toEqual([
      "browserOpen the pricing page",
    ]);
    expect(card?.querySelector(".island-row-state")?.getAttribute("aria-label")).toBe("Working");
    // The frame: before the layer of windows and bars, at the island's region as the canvas shows it.
    const frame = d.root.querySelector<HTMLElement>(".island-frame");
    expect(frame?.parentElement?.nextElementSibling).toBe(d.layer);
    const place = d.store.get().islands.places[1];
    expect(frame?.style.transform).toBe(`translate(${place?.x}px, ${place?.y}px)`);
    expect(frame?.style.width).toBe(`${place?.w}px`);
    d.end();
    expect(d.root.querySelector(".islands, .island-frames")).toBeNull();
  });

  it("goes to the island on a press on its request, where the card stands in its column with the way back", async () => {
    const d = await desk();
    d.tasks(task(1, [row("browser")]));
    await d.open("browser");
    await d.settle();
    await d.press(d.card()?.querySelector(".island-title"));
    const place = d.store.get().islands.places[1];
    if (!place) throw new Error("no island");
    expect(panOf(d.store.get())).toEqual(panFor(place));
    const card = d.card();
    expect(card?.dataset.dock).toBe("island");
    const dock = card?.parentElement;
    expect(dock?.parentElement?.className).toBe("islands");
    // The island's top left corner is at the free area's, the card a gap inside it.
    expect(dock?.style.transform).toBe(`translate(${76 + GAP}px, ${72 + GAP}px) scale(1)`);
    // The way back and her tasks button lead the island's column, clear of its windows.
    const home = dock?.querySelector(".island-home");
    expect(home?.textContent).toBe("My work");
    expect(dock?.querySelector(".island-tasks")?.textContent).toBe("Tasks1");
    await d.press(home);
    expect(panOf(d.store.get())).toEqual({ x: 0, y: 0 });
    expect(d.card()?.dataset.dock).toBe("edge");
    expect(d.root.querySelector(".island-home")).toBeNull();
    d.end();
  });

  it("stands the other islands' cards under the card of the island the person is at", async () => {
    const d = await desk();
    d.tasks(task(1, [row("browser")]), task(2, [row("mail", "needs")], { state: "waiting" }));
    await d.open("browser");
    await d.settle();
    const edge = d.root.querySelector(".islands-edge");
    const lines = () =>
      [...(edge?.querySelectorAll<HTMLElement>(".island-card") ?? [])].map((c) => c.dataset.line);
    // What waits for the person first, both at the edge of the app.
    expect(edge?.parentElement?.className).toBe("islands");
    expect(lines()).toEqual(["2", "1"]);
    await d.press(d.card(1)?.querySelector(".island-title"));
    const dock = d.card(1)?.parentElement;
    expect(dock?.parentElement?.className).toBe("islands");
    expect(edge?.parentElement).toBe(dock);
    expect(lines()).toEqual(["2"]);
    expect(d.card(2)?.dataset.dock).toBe("edge");
    await d.press(dock?.querySelector(".island-home"));
    expect(edge?.parentElement?.className).toBe("islands");
    expect(edge?.querySelectorAll(".island-card")).toHaveLength(2);
    d.end();
  });

  it("has her tasks button over the cards, which opens her task panel and closes it, and no map", async () => {
    const d = await desk();
    d.tasks(task(1, [row("browser")]), task(2, [row("mail", "needs")], { state: "waiting" }));
    await d.open("browser");
    await d.settle();
    const button = () => d.root.querySelector<HTMLElement>(".islands-edge .island-tasks");
    // Both go on: the button counts them, in the top right over the cards.
    expect(button()?.querySelector(".island-tasks-count")?.textContent).toBe("2");
    expect(button()?.getAttribute("aria-expanded")).toBe("false");
    expect(d.root.querySelector(".island-map-button, .islands-map")).toBeNull();
    await d.press(button());
    expect(d.store.get().taskPanel).toBe(true);
    expect(button()?.getAttribute("aria-expanded")).toBe("true");
    expect(button()?.getAttribute("title")).toBe("Close Eris's tasks");
    expect(d.root.querySelector(".islands-edge")?.getAttribute("data-tasks")).toBe("open");
    await d.press(button());
    expect(d.store.get().taskPanel).toBe(false);
    d.end();
  });

  it("drops the way back once the person pans away by hand", async () => {
    const d = await desk();
    d.tasks(task(1, [row("browser")]));
    await d.open("browser");
    await d.settle();
    await d.press(d.card()?.querySelector(".island-title"));
    await d.wm.edit([{ op: "pan", to: { x: -30, y: 0 } }]);
    await d.settle();
    expect(d.store.get().islands.away).toBeNull();
    expect(d.root.querySelector(".island-home")).toBeNull();
    d.end();
  });

  it("opens the task in the task panel for an island with no window", async () => {
    const d = await desk();
    d.tasks(task(1, [row("mail", "needs")], { state: "waiting" }));
    await d.settle();
    expect(d.card()?.dataset.status).toBe("waiting");
    expect(d.root.querySelector(".island-frame")).toBeNull();
    await d.press(d.card()?.querySelector(".island-title"));
    expect(d.store.get().taskPanel).toBe(true);
    expect(d.store.get().erisThreadPicked).toMatchObject({ task: 1 });
    d.end();
  });

  it("puts an ended island away on its close button, and lets one with no window go a minute after", async () => {
    const d = await desk();
    d.tasks(task(1, [row("browser")]));
    await d.open("browser");
    await d.settle();
    expect(d.card()?.querySelector(".island-dismiss"), "at work: not put away").toBeNull();
    d.tasks(task(1, [row("browser", "done")], { state: "done", endedAt: d.clock.now() }));
    await d.settle();
    await d.press(d.card()?.querySelector(".island-dismiss"));
    expect(d.card()).toBeUndefined();
    expect(d.store.get().islands.gone).toEqual([1]);
    // A line that failed with no window: its card is seen for a minute.
    d.tasks(
      task(2, [row("mail", "failed", { message: "No network" })], {
        state: "failed",
        endedAt: d.clock.now(),
      }),
    );
    await d.settle();
    expect(d.card(2)?.dataset.status).toBe("failed");
    d.clock.advance(60_001);
    expect(d.card(2)).toBeUndefined();
    d.end();
  });

  it("marks a card partly failed, and keeps the answer that came back with its button", async () => {
    const d = await desk();
    d.tasks(task(1, [], { state: "done", endedAt: d.clock.now(), batches: ["b1"] }));
    d.store.set({
      helpers: [
        helper("h1", { state: "done", endedAt: d.clock.now() }),
        helper("h2", { name: "Codex", agent: "codex", state: "failed", text: "No network" }),
      ],
    });
    await d.settle();
    expect(d.card()?.dataset.status).toBe("partial");
    expect(d.card()?.querySelector(".island-head .task-status")?.getAttribute("data-status")).toBe(
      "partial",
    );
    const rows = [...(d.card()?.querySelectorAll<HTMLElement>(".island-row") ?? [])];
    expect(rows.map((r) => [r.dataset.row, r.dataset.state])).toEqual([
      ["handed:h2", "failed"],
      ["handed:h1", "done"],
    ]);
    expect(rows[1]?.querySelector(".island-row-open")?.getAttribute("aria-label")).toBe(
      "Claude Code: Open",
    );
    d.end();
  });

  it("says how many windows she closed, and brings them back on its button (ADR 0802)", async () => {
    const d = await desk();
    const log = watchClosed({ ...d.ctx });
    await log.ready;
    d.tasks(task(1, [row("browser"), row("sheet")]));
    await d.open("browser");
    await d.open("sheet");
    await d.settle();
    d.tasks(
      task(1, [row("browser", "done"), row("sheet", "done", { made: true })], {
        state: "done",
        endedAt: d.clock.now(),
      }),
    );
    d.clock.advance(DONE_WITH_MS + 100);
    await d.settle();
    expect(d.store.get().wm.ids).not.toContain("browser");
    const card = d.card();
    // Ended, the card lists the result and says what she closed.
    expect([...(card?.querySelectorAll(".island-row") ?? [])].map((r) => r.textContent)).toEqual([
      "sheetSearch",
    ]);
    const note = card?.querySelector('.island-note[data-note="closed"]');
    expect(note?.textContent).toBe("Windows closed after use: 1");
    const again = note?.querySelector('[data-act="reopen"]');
    expect(again?.getAttribute("aria-label")).toBe("Reopen the windows Eris closed");
    await d.press(again);
    expect(d.store.get().wm.ids).toContain("browser");
    expect(d.store.get().islands.away).toMatchObject({ line: 1 });
    expect(d.card()?.querySelector(".island-note")).toBeNull();
    d.end();
  });

  it("lists what waits for the person's word when she asks first, and closes it on its button (ADR 0802)", async () => {
    const d = await desk();
    d.settings.set(ISLANDS_CLOSING, "ask");
    d.tasks(task(1, [row("browser"), row("sheet")]));
    await d.open("browser");
    await d.open("sheet");
    await d.settle();
    d.tasks(
      task(1, [row("browser", "done"), row("sheet", "done", { made: true })], {
        state: "done",
        endedAt: d.clock.now(),
      }),
    );
    d.clock.advance(DONE_WITH_MS + 100);
    await d.settle();
    const note = d.card()?.querySelector('.island-note[data-note="spare"]');
    expect(note?.textContent).toBe("Windows no longer needed: 1");
    const close = note?.querySelector('[data-act="close"]');
    expect(close?.getAttribute("aria-label")).toBe("Close the windows Eris is done with");
    await d.press(close);
    expect(d.store.get().wm.ids).not.toContain("browser");
    expect(d.card()?.querySelector('.island-note[data-note="closed"]')).not.toBeNull();
    d.end();
  });

  it("shows no card while the screen is shared", async () => {
    const d = await desk();
    d.tasks(task(1, [row("browser")]));
    await d.open("browser");
    await d.settle();
    expect(d.card()).not.toBeUndefined();
    d.attention.take({ ...d.attention.now(), hud: false });
    expect(d.card()).toBeUndefined();
    d.attention.take({ ...d.attention.now(), hud: true });
    expect(d.card()).not.toBeUndefined();
    d.end();
  });

  it("shows the rows of the first two cards at the edge, the request and state of the rest", async () => {
    const d = await desk();
    d.tasks(
      task(1, [row("mail", "needs")], { state: "waiting" }),
      task(2, [row("notes2", "needs")], { state: "waiting" }),
      task(3, [row("sheet", "needs")], { state: "waiting" }),
    );
    await d.settle();
    const cards = [...d.root.querySelectorAll<HTMLElement>(".islands-edge .island-card")];
    expect(cards.map((c) => c.dataset.line)).toEqual(["1", "2", "3"]);
    expect(cards.map((c) => c.querySelectorAll(".island-row").length)).toEqual([1, 1, 0]);
    expect(cards[2]?.querySelector(".island-more")?.textContent).toBe("1 more");
    d.end();
  });
});
