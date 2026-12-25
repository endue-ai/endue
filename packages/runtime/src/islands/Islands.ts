/**
 * Her work's islands on the desk (ADR 0800). Each island's region is framed on the open desk, under
 * its windows: the page's own pixels, which the compositor shows only where no window lies. Its
 * card (`card.ts`) is a part the compositor draws over windows (`desk.floats`): at the right edge
 * of the app, one under another, while the island is out of sight, and in the island's own column
 * while the person is at it. A bar over the cards holds the button back to their own work while
 * they are at an island, and the one that opens her task panel, where every task is listed (ADR
 * 0904). The map of the islands (`MapPanel.ts`) opens from the agent bar (ADR 0969). At the edge
 * the bar stands in the top right; at an island it leads the island's column, clear of its windows'
 * title bars. A press
 * on a card's request brings its island into sight (`go.ts`); one with no window opens its task
 * in the task panel. The cards are not shown while the screen is shared: they say what was asked. A card's
 * buttons also close the windows her work is done with and bring back those she closed
 * (`close.ts`, ADR 0802). This file draws what `model.ts` works out from the store, whenever the
 * store changes or an ended island is due to go.
 */
import { showsOverApps } from "../attention/state";
import type { ShellCtx } from "../shell/context";
import { attr, h, listen, render } from "../shell/dom";
import { panOf } from "../shell/Pan";
import { zoomOf } from "../sweep/group";
import { mountClosingAsk } from "./ask";
import { cardOf, homeButton, tasksButton } from "./card";
import { closeSpare, mountClosing, reopen } from "./close";
import { defineClosingCommands } from "./close-commands";
import { islandsText } from "./copy";
import { defineIslandCommands, goHome, leftIsland, openRow, putAway, showIsland } from "./go";
import { mountIslandsMap } from "./MapPanel";
import { type Island, islandsOf, nextChange } from "./model";
import { mountIslands, screenOf } from "./mount";
import { windowName } from "./names";
import { GAP, inSight, seen } from "./place";

/** The most rows a card shows in its island's column, and at the edge of the app. */
const ROWS = { island: 8, edge: 3 } as const;
/** The cards at the edge that show their rows: those after them say their request and state only. */
const WHOLE_AT_EDGE = 2;
/** What the tasks button counts: islands whose work goes on. */
const GOING = new Set<Island["status"]>(["waiting", "running", "handed"]);

interface Entry {
  dock: HTMLElement;
  card: HTMLElement;
  frame: HTMLElement;
  said: string;
}

/** Draw the islands' frames under `layer` in `root` and their cards in `layer`; returns the end. */
export function mountIslandCards(root: HTMLElement, layer: HTMLElement, ctx: ShellCtx): () => void {
  const frames = h("div", { class: "island-frames", "aria-hidden": "true" });
  const edge = h("div", { class: "islands-edge" });
  const cards = h("div", { class: "islands" }, edge);
  /** Over the cards: the way back from an island, and her task panel's button (ADR 0904). */
  const bar = h("div", { class: "island-bar" });
  root.insertBefore(frames, layer);
  layer.append(cards);
  const entries = new Map<number, Entry>();
  let listed: Island[] = [];
  let due: (() => void) | undefined;

  const entryOf = (line: number): Entry => {
    let entry = entries.get(line);
    if (!entry) {
      const card = h("section", { class: "island-card", "data-line": line });
      const dock = h("div", { class: "island-dock", "data-line": line }, card);
      entry = {
        dock,
        card,
        frame: h("div", { class: "island-frame", "data-line": line }),
        said: "",
      };
      entries.set(line, entry);
    }
    return entry;
  };

  const draw = (): void => {
    const s = ctx.store.get();
    const now = ctx.ticker.now();
    // Left by hand, the island is no longer where the person is.
    const left = leftIsland(s);
    if (left) {
      ctx.store.set({ islands: left });
      return;
    }
    const sharing = !!ctx.attention && !showsOverApps(ctx.attention.now());
    const name = (id: string) => windowName(ctx, id);
    listed = sharing ? [] : islandsOf(s, ctx.tr, now, name);
    const [pan, zoom, screen] = [panOf(s), zoomOf(s), screenOf(s)];
    const lines = new Set(listed.map((i) => i.line));
    for (const [line, entry] of entries) {
      if (lines.has(line)) continue;
      entry.dock.remove();
      entry.frame.remove();
      entries.delete(line);
    }
    attr(edge, "data-tasks", s.taskPanel ? "open" : null);
    const hereOf = (island: Island) => {
      const place = s.islands.places[island.line];
      return place && place.desktop === s.wm.here ? place : undefined;
    };
    // The island the person is at: its card stands in its own column, the others' under it.
    const at = listed.find((island) => {
      const here = hereOf(island);
      return !!here && inSight(here, pan, zoom, screen);
    });
    // Out of sight, the cards stand at the edge of the app; at an island, in its column.
    const host = at ? entryOf(at.line).dock : cards;
    // Out of the dock it stood in before that dock joins the others.
    if (edge.parentElement !== host && edge.parentElement !== cards) cards.append(edge);
    // The bar leads the island's column while the person is there, the cards at the edge (the top
    // right) else. It says how many of her tasks go on, and opens the panel that lists them.
    const going = listed.filter((i) => GOING.has(i.status)).length;
    const where = at && s.islands.away ? "away" : "home";
    const said = `${s.lang}:${where}:${s.taskPanel}:${going}`;
    if (bar.dataset.said !== said) {
      bar.dataset.said = said;
      render(bar, () => [
        where === "away" ? homeButton(s.lang) : null,
        tasksButton(s.lang, s.taskPanel, going),
      ]);
    }
    const lead = at ? entryOf(at.line).dock : edge;
    if (!listed.length) bar.remove();
    else if (lead.firstElementChild !== bar) lead.prepend(bar);
    const skip = bar.parentElement === edge ? 1 : 0;
    let others = 0;
    for (const island of listed) {
      const entry = entryOf(island.line);
      const here = hereOf(island);
      const mine = island === at;
      const rows = mine ? ROWS.island : others < WHOLE_AT_EDGE ? ROWS.edge : 0;
      const said = JSON.stringify([island, rows, s.lang]);
      if (said !== entry.said) {
        entry.said = said;
        render(entry.card, () => cardOf(s.lang, island, rows));
        attr(entry.card, "data-status", island.status);
        attr(
          entry.card,
          "aria-label",
          islandsText(s.lang, "label", { n: island.n, title: island.title }),
        );
      }
      attr(entry.card, "data-dock", mine ? "island" : "edge");
      if (here) {
        const r = seen(here, pan, zoom);
        const box = `translate(${Math.round(r.x)}px, ${Math.round(r.y)}px)`;
        if (entry.frame.style.transform !== box) entry.frame.style.transform = box;
        const [w, h] = [`${Math.round(r.w)}px`, `${Math.round(r.h)}px`];
        if (entry.frame.style.width !== w) entry.frame.style.width = w;
        if (entry.frame.style.height !== h) entry.frame.style.height = h;
        if (entry.frame.parentElement !== frames) frames.append(entry.frame);
        attr(entry.frame, "data-status", island.status);
      } else entry.frame.remove();
      if (mine && here) {
        const r = seen({ ...here, x: here.x + GAP, y: here.y + GAP }, pan, zoom);
        const to = `translate(${Math.round(r.x)}px, ${Math.round(r.y)}px) scale(${zoom})`;
        if (entry.dock.style.transform !== to) entry.dock.style.transform = to;
        if (entry.dock.parentElement !== cards) cards.append(entry.dock);
      } else {
        if (entry.dock.style.transform) entry.dock.style.transform = "";
        if (edge.children[others + skip] !== entry.dock)
          edge.insertBefore(entry.dock, edge.children[others + skip] ?? null);
        others++;
      }
    }
    if (edge.parentElement !== host) host.append(edge);
    // The island the person was at is gone: back to their own work.
    const away = s.islands.away;
    if (away && !sharing && !lines.has(away.line)) void goHome(ctx);
    due?.();
    const next = nextChange(s, now);
    due = next === undefined ? undefined : ctx.ticker.after(next - now + 1, draw);
  };

  const islandOf = (el: Element) =>
    listed.find((i) => String(i.line) === el.getAttribute("data-line"));
  const press = (e: Event): void => {
    const el = (e.target as Element | null)?.closest<HTMLElement>("[data-act]");
    if (!el || !cards.contains(el)) return;
    const act = el.dataset.act;
    const island = islandOf(el);
    if (act === "home") void goHome(ctx);
    else if (act === "tasks") ctx.store.set({ taskPanel: !ctx.store.get().taskPanel });
    else if (!island) return;
    else if (act === "dismiss") putAway(ctx, island.line);
    else if (act === "close") void closeSpare(ctx, island.line).catch(() => undefined);
    else if (act === "reopen") {
      // A row brings back its own windows; the card's line, every one she closed.
      const row = island.rows.find((r) => r.key === el.dataset.row);
      void reopen(ctx, island.line, row?.closed).catch(() => undefined);
    } else if (act === "open") {
      const row = island.rows.find((r) => r.key === el.dataset.row);
      if (row) void openRow(ctx, island, row).catch(() => undefined);
    } else showIsland(ctx, island);
  };

  const offs = [
    mountIslands(ctx),
    mountIslandsMap(root, ctx),
    mountClosing(ctx),
    mountClosingAsk(ctx),
    defineIslandCommands(ctx),
    defineClosingCommands(ctx),
    listen(cards, "click", press),
    ctx.store.watch(
      (s) => [
        s.erisTasks,
        s.helpers,
        s.localSteps,
        s.islands,
        s.wm.windows,
        s.wm.here,
        s.wm.screen,
        s.pan,
        s.zoom,
        s.lang,
        s.taskPanel,
      ],
      draw,
    ),
    ctx.attention?.watch(draw),
  ];
  draw();
  return () => {
    due?.();
    for (const off of offs) off?.();
    frames.remove();
    cards.remove();
  };
}
