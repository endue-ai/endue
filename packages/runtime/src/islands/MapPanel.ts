/**
 * The map of her work's islands on the desk (ADR 0804): a panel with the person's own work and
 * every island side by side as they lie on the canvas (`map-tiles.ts`), each drawn small with its
 * windows to scale, its request, how it stands and how many windows it has; where the person is
 * now is marked. Choosing one goes there, gliding (`go.ts`), and closes the map; the arrow keys
 * move between them; Esc or a click outside closes it and the keys go back to where they were.
 * It is the desktops overview's kind of panel (ADR 0117): a modal on a scrim, which the
 * compositor draws over the windows. desk.islands.map opens it for a key, the talk line and Eris.
 * Not while the screen is shared: it says what was asked, as the cards do.
 */
import { showsOverApps } from "../attention/state";
import { CommandError } from "../commands";
import type { ShellCtx } from "../shell/context";
import { h, listen, render } from "../shell/dom";
import { icon } from "../shell/icons";
import { containModal } from "../shell/modal";
import type { Rect } from "../wm/types";
import { statusMark } from "./card";
import { type IslandsCopyKey, islandsText } from "./copy";
import { goHome, showIsland } from "./go";
import { type MapTile, mapOf } from "./map-tiles";
import { type IslandStatus, islandsOf } from "./model";
import { screenOf } from "./mount";
import { windowName } from "./names";
import { freeArea } from "./place";

export const MAP = "desk.islands.map";
const POPOVER = "islands-map";

const STANDS: Record<IslandStatus, IslandsCopyKey> = {
  waiting: "stateWaiting",
  running: "stateWorking",
  handed: "stateWorking",
  done: "stateDone",
  failed: "stateFailed",
  stopped: "stateStopped",
};

const percent = (n: number) => `${Math.round(n * 10000) / 100}%`;

/**
 * Where a tile's region is drawn in a box of the free area's proportions, each side from 0 to 1:
 * as large as fits, in the middle, so every tile is the same size and no window is stretched.
 */
export function fitted(region: Rect, box: { w: number; h: number }): Rect {
  const scale = Math.min(box.w / region.w, box.h / region.h);
  const [w, h] = [(region.w * scale) / box.w, (region.h * scale) / box.h];
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

export interface IslandsMap {
  /** Open (true), close (false) or toggle it; false when it cannot open. */
  toggle(open?: boolean): boolean;
  dispose(): void;
}

/** The map in `root`, opened by its command and by whoever holds it. */
export function mountIslandsMap(root: HTMLElement, ctx: ShellCtx): IslandsMap {
  const doc = root.ownerDocument;
  const say = (key: IslandsCopyKey, vars?: Record<string, string | number>) =>
    islandsText(ctx.store.get().lang, key, vars);
  const grid = h("div", { class: "islands-map-grid" });
  const panel = h(
    "section",
    {
      class: "dialog islands-map-panel",
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "islands-map-title",
    },
    h("h2", { class: "dialog-title", id: "islands-map-title" }),
    h("p", { class: "dialog-hint" }),
    grid,
  );
  const scrim = h("div", { class: "scrim islands-map" }, panel);
  let release: (() => void) | undefined;
  let watching: (() => void) | undefined;
  let tiles: MapTile[] = [];

  const sharing = () => !!ctx.attention && !showsOverApps(ctx.attention.now());
  const listed = () => {
    const s = ctx.store.get();
    return islandsOf(s, ctx.tr, ctx.ticker.now(), (id) => windowName(ctx, id));
  };

  const tileOf = (tile: MapTile): HTMLElement => {
    const box = freeArea(screenOf(ctx.store.get()), { x: 0, y: 0 });
    const at = fitted(tile.region ?? box, box);
    const island = tile.island;
    const count = tile.windows.length
      ? say("windows", { n: tile.windows.length })
      : say("noWindows");
    const name = island ? island.title : say("homeShort");
    const facts = island
      ? [say("number", { n: island.n }), say(STANDS[island.status]), count]
      : [count];
    const label = [
      island ? say("label", { n: island.n, title: island.title }) : name,
      ...facts.slice(island ? 1 : 0),
      ...(tile.here ? [say("mapHere")] : []),
    ].join(", ");
    return h(
      "button",
      {
        class: "btn btn-outline island-tile",
        type: "button",
        "data-key": `island-tile-${tile.key}`,
        "data-tile": String(tile.key),
        "data-status": island?.status,
        "aria-current": tile.here ? "true" : undefined,
        "aria-label": label,
      },
      h(
        "span",
        {
          class: "desk-map",
          "aria-hidden": "true",
          style: { "aspect-ratio": `${box.w} / ${box.h}` },
        },
        tile.windows.map((p) =>
          h(
            "span",
            {
              class: "desk-map-window",
              "data-window": p.id,
              style: {
                left: percent(at.x + p.x * at.w),
                top: percent(at.y + p.y * at.h),
                width: percent(p.w * at.w),
                height: percent(p.h * at.h),
              },
            },
            h("span", {}, windowName(ctx, p.id)),
          ),
        ),
      ),
      h(
        "span",
        { class: "island-tile-name" },
        island ? statusMark(island.status) : icon("user", 12),
        h("strong", {}, name),
      ),
      h("span", { class: "island-tile-meta" }, facts.join(" · ")),
    );
  };

  const draw = () => {
    panel.querySelector(".dialog-title")?.replaceChildren(say("mapTitle"));
    panel.querySelector(".dialog-hint")?.replaceChildren(say("mapHint"));
    const at = (doc.activeElement as HTMLElement | null)?.dataset?.tile;
    tiles = mapOf(ctx.store.get(), listed());
    render(grid, () => tiles.map(tileOf));
    // The keys stay on the tile they were on, drawn anew.
    if (at) grid.querySelector<HTMLElement>(`[data-tile="${at}"]`)?.focus();
  };

  const close = () => {
    if (!scrim.isConnected) return;
    watching?.();
    watching = undefined;
    scrim.remove();
    release?.();
    release = undefined;
    if (ctx.store.get().popover === POPOVER) ctx.store.set({ popover: null });
  };
  const open = (): boolean => {
    if (scrim.isConnected) return true;
    if (sharing()) return false;
    ctx.store.set({ popover: POPOVER });
    draw();
    root.append(scrim);
    release = containModal(panel, close, root);
    watching = ctx.store.watch(
      (s) => [s.erisTasks, s.helpers, s.islands, s.wm.windows, s.wm.here, s.pan, s.zoom, s.lang],
      draw,
    );
    grid.querySelector<HTMLElement>('.island-tile[aria-current="true"]')?.focus();
    return true;
  };

  const choose = (tile: MapTile) => {
    close();
    if (tile.island) showIsland(ctx, tile.island);
    else void goHome(ctx);
  };
  const columns = () => {
    const cards = [...grid.querySelectorAll<HTMLElement>(".island-tile")];
    const top = cards[0]?.offsetTop;
    return Math.max(1, cards.filter((c) => c.offsetTop === top).length);
  };

  const offs = [
    // A click outside, Esc through the desk or another popover closes it; so does sharing.
    ctx.store.watch(
      (s) => s.popover,
      (popover) => popover !== POPOVER && close(),
    ),
    ctx.attention?.watch(() => sharing() && close()),
    listen(scrim, "click", (e) => e.target === scrim && close()),
    listen(grid, "click", (e) => {
      const key = (e.target as Element | null)?.closest<HTMLElement>(".island-tile")?.dataset.tile;
      const tile = tiles.find((t) => String(t.key) === key);
      if (tile) choose(tile);
    }),
    listen(grid, "keydown", (e) => {
      const cards = [...grid.querySelectorAll<HTMLElement>(".island-tile")];
      const at = cards.indexOf(doc.activeElement as HTMLElement);
      const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns(), ArrowUp: -columns() }[
        e.key
      ];
      if (at < 0 || !step) return;
      cards[Math.max(0, Math.min(cards.length - 1, at + step))]?.focus();
      e.preventDefault();
    }),
    ctx.runtime.commands.define(MAP, {
      title: () => say("map"),
      owner: "desk",
      run: () => {
        if (sharing()) throw new CommandError("failed", say("mapSharing"));
        const islands = listed();
        if (!islands.length) throw new CommandError("failed", say("mapEmpty"));
        open();
        return { islands: islands.map((i) => ({ island: i.n, title: i.title, status: i.status })) };
      },
      agent: {
        description:
          "Open the map of the work islands: the person's own work and every island side by side, each drawn small with its windows, its request and how it stands. The person chooses one to go there. Use it when they ask where everything is or to see all the work at once; to bring one island into sight use desk.islands.show.",
        args: { type: "object", properties: {}, additionalProperties: false },
      },
    }),
  ];
  return {
    toggle(want) {
      const next = want ?? !scrim.isConnected;
      if (next) return open();
      close();
      return true;
    },
    dispose() {
      for (const off of offs) off?.();
      close();
    },
  };
}
