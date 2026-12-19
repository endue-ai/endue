/**
 * The map of her work's islands on the desk (ADR 0804, ADR 0826): a panel with the person's own
 * work and every island at work side by side as they lie on the canvas (`map-tiles.ts`), then,
 * under "Ended", the islands whose work ended, kept until the person puts them away; its one button
 * puts them all away. Each tile (`map-tile.ts`) is drawn small with its windows to scale, or the
 * work it handed off when it has none, and says its request, how it stands and what it holds; the
 * one the person is at says so. Choosing one goes there, gliding (`go.ts`), and closes the map; the
 * arrow keys move between them; Esc or a click outside closes it and the keys go back to where
 * they were. It is the desktops overview's kind of panel (ADR 0117): a modal on a scrim, which
 * the compositor draws over the windows. desk.islands.map opens it for a key, the talk line and
 * Eris. Not while the screen is shared: it says what was asked, as the cards do.
 */
import { showsOverApps } from "../attention/state";
import { CommandError } from "../commands";
import type { ShellCtx } from "../shell/context";
import { h, listen, render } from "../shell/dom";
import { containModal } from "../shell/modal";
import { type IslandsCopyKey, islandsText } from "./copy";
import { goHome, putAway, showIsland } from "./go";
import { tileOf } from "./map-tile";
import { type MapTile, mapOf } from "./map-tiles";
import { islandsOf } from "./model";
import { screenOf } from "./mount";
import { windowName } from "./names";
import { freeArea } from "./place";

export { fitted } from "./map-tile";

export const MAP = "desk.islands.map";
const POPOVER = "islands-map";

const isEnded = (tile: MapTile) => tile.island?.group === "ended";

/** The tile nearest `from` in the next row of `tiles` down (or up), as they are drawn; none past the last. */
function across(from: HTMLElement, tiles: HTMLElement[], down: boolean): HTMLElement | undefined {
  const at = from.getBoundingClientRect();
  const beyond = tiles.filter((t) => {
    const top = t.getBoundingClientRect().top;
    return down ? top > at.top + 1 : top < at.top - 1;
  });
  if (!beyond.length) return undefined;
  const tops = beyond.map((t) => t.getBoundingClientRect().top);
  const row = down ? Math.min(...tops) : Math.max(...tops);
  const mid = (r: DOMRect) => r.left + r.width / 2;
  const off = (t: HTMLElement) => Math.abs(mid(t.getBoundingClientRect()) - mid(at));
  return beyond
    .filter((t) => Math.abs(t.getBoundingClientRect().top - row) < 1)
    .sort((a, b) => off(a) - off(b))[0];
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
  /** What ended, under its heading, with the button that puts it all away. */
  const ended = h("section", {
    class: "islands-map-ended",
    "aria-labelledby": "islands-map-ended",
  });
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
    ended,
  );
  const scrim = h("div", { class: "scrim islands-map" }, panel);
  let release: (() => void) | undefined;
  let watching: (() => void) | undefined;
  let tiles: MapTile[] = [];

  const sharing = () => !!ctx.attention && !showsOverApps(ctx.attention.now());
  /** The islands the map shows: those of the cards, and what ended until it is put away. */
  const listed = () => {
    const s = ctx.store.get();
    return islandsOf(s, ctx.tr, ctx.ticker.now(), (id) => windowName(ctx, id), { keep: true });
  };

  const draw = () => {
    const s = ctx.store.get();
    panel.querySelector(".dialog-title")?.replaceChildren(say("mapTitle"));
    panel.querySelector(".dialog-hint")?.replaceChildren(say("mapHint"));
    const at = (doc.activeElement as HTMLElement | null)?.dataset?.tile;
    tiles = mapOf(s, listed());
    const box = freeArea(screenOf(s), { x: 0, y: 0 });
    const drawn = (tile: MapTile) => tileOf(s.lang, tile, box, (id) => windowName(ctx, id));
    const over = tiles.filter(isEnded);
    render(grid, () => tiles.filter((t) => !isEnded(t)).map(drawn));
    render(ended, () =>
      over.length
        ? [
            h(
              "div",
              { class: "islands-map-ended-head" },
              h("h3", { class: "islands-map-part", id: "islands-map-ended" }, say("mapEnded")),
              h(
                "button",
                {
                  class: "btn btn-outline btn-xs islands-map-put-away",
                  type: "button",
                  "data-act": "put-away",
                  "data-key": "islands-map-put-away",
                },
                say("mapPutAway"),
              ),
            ),
            h("div", { class: "islands-map-grid" }, ...over.map(drawn)),
          ]
        : [],
    );
    // The keys stay on the tile they were on, drawn anew.
    if (at) panel.querySelector<HTMLElement>(`[data-tile="${at}"]`)?.focus();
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
    panel.querySelector<HTMLElement>('.island-tile[aria-current="true"]')?.focus();
    return true;
  };

  const choose = (tile: MapTile) => {
    close();
    if (tile.island) showIsland(ctx, tile.island);
    else void goHome(ctx);
  };
  /** Every ended island put away; with no island left, the map has nothing more to show. */
  const putAllAway = () => {
    for (const tile of tiles.filter(isEnded)) if (tile.island) putAway(ctx, tile.island.line);
    if (!listed().length) close();
  };

  const offs = [
    // A click outside, Esc through the desk or another popover closes it; so does sharing.
    ctx.store.watch(
      (s) => s.popover,
      (popover) => popover !== POPOVER && close(),
    ),
    ctx.attention?.watch(() => sharing() && close()),
    listen(scrim, "click", (e) => e.target === scrim && close()),
    listen(panel, "click", (e) => {
      const target = e.target as Element | null;
      if (target?.closest('[data-act="put-away"]')) return putAllAway();
      const key = target?.closest<HTMLElement>(".island-tile")?.dataset.tile;
      const tile = tiles.find((t) => String(t.key) === key);
      if (tile) choose(tile);
    }),
    listen(panel, "keydown", (e) => {
      const cards = [...panel.querySelectorAll<HTMLElement>(".island-tile")];
      const from = doc.activeElement as HTMLElement;
      const at = cards.indexOf(from);
      if (at < 0) return;
      const next =
        e.key === "ArrowRight"
          ? cards[Math.min(cards.length - 1, at + 1)]
          : e.key === "ArrowLeft"
            ? cards[Math.max(0, at - 1)]
            : e.key === "ArrowDown" || e.key === "ArrowUp"
              ? (across(from, cards, e.key === "ArrowDown") ?? from)
              : undefined;
      if (!next) return;
      next.focus();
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
          "Open the map of the work islands: the person's own work and every island side by side, each drawn small with its windows or the work it handed to agents, its request and how it stands, then the work that ended until the person puts it away. The person chooses one to go there. Use it when they ask where everything is or to see all the work at once; to bring one island into sight use desk.islands.show.",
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
