/**
 * One tile of the work map (`MapPanel.ts`, ADR 0804, ADR 0826): the person's own work or an island,
 * drawn small in a box of the free area's proportions. A tile with windows draws them to scale. An
 * island with none draws its pieces of work in the box instead, one line each (who, and how it
 * stands), with her plan's progress while it works, and the line under it counts the work it
 * handed off and how much of it failed. Under the box: its request and its mark, then its number
 * (none once its work ended: a new request may have it), how it stands and what it holds. The tile
 * the person is at says so in words, in a corner of its box.
 */
import type { Language } from "@endue-ai/bridge";
import { type Child, h } from "../shell/dom";
import { icon } from "../shell/icons";
import type { Rect } from "../wm/types";
import { rowsInOrder, stateMark, statusMark } from "./card";
import { type IslandsCopyKey, islandsText } from "./copy";
import type { MapTile } from "./map-tiles";
import type { Island, IslandStatus } from "./model";

const STANDS: Record<IslandStatus, IslandsCopyKey> = {
  waiting: "stateWaiting",
  running: "stateWorking",
  handed: "stateWorking",
  done: "stateDone",
  partial: "statePartial",
  failed: "stateFailed",
  stopped: "stateStopped",
};

/** The most pieces of work a tile lists in its box; past them it says how many more there are. */
const ROWS = 4;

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

/** What a tile holds, in words: its windows, else the work it handed off and how much failed. */
function holds(lang: Language, tile: MapTile): string[] {
  const say = (key: IslandsCopyKey, n: number) => islandsText(lang, key, { n });
  if (tile.windows.length) return [say("windows", tile.windows.length)];
  const handed = tile.island?.rows.filter((r) => r.view) ?? [];
  if (!handed.length) return [islandsText(lang, "noWindows")];
  const failed = handed.filter((r) => r.state === "failed").length;
  return [say("handed", handed.length), ...(failed ? [say("handedFailed", failed)] : [])];
}

/** The pieces of work of an island with no window, drawn in its box. */
function workOf(lang: Language, island: Island): Child[] {
  const rows = rowsInOrder(island);
  const shown = rows.slice(0, ROWS);
  const more = rows.length - shown.length;
  const { progress } = island;
  return [
    h(
      "span",
      { class: "island-tile-rows" },
      ...shown.map((row) =>
        h(
          "span",
          { class: "island-tile-row", "data-state": row.state },
          stateMark(lang, row.state),
          h("span", { class: "island-tile-who" }, row.who),
        ),
      ),
      more > 0
        ? h("span", { class: "island-tile-more" }, islandsText(lang, "more", { n: more }))
        : null,
    ),
    progress
      ? h("progress", {
          class: "desk-progress island-tile-progress",
          max: progress.total,
          value: progress.done,
        })
      : null,
  ];
}

/** Tile `tile` as a button, in a box of the free area `box`'s proportions; `nameOf` names a window. */
export function tileOf(
  lang: Language,
  tile: MapTile,
  box: Rect,
  nameOf: (window: string) => string,
): HTMLElement {
  const say = (key: IslandsCopyKey, vars?: Record<string, string | number>) =>
    islandsText(lang, key, vars);
  const at = fitted(tile.region ?? box, box);
  const island = tile.island;
  const ended = island?.group === "ended";
  const name = island ? island.title : say("homeShort");
  const stands = island ? [say(STANDS[island.status])] : [];
  const facts = [...stands, ...holds(lang, tile)];
  const numbered = island && !ended;
  const label = [
    numbered ? say("label", { n: island.n, title: island.title }) : name,
    ...facts,
    ...(tile.here ? [say("mapHere")] : []),
  ].join(", ");
  const drawn = tile.windows.length
    ? tile.windows.map((p) =>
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
          h("span", {}, nameOf(p.id)),
        ),
      )
    : island
      ? workOf(lang, island)
      : [];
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
      ...drawn,
      tile.here ? h("span", { class: "island-tile-here" }, say("hereTag")) : null,
    ),
    h(
      "span",
      { class: "island-tile-name" },
      island ? statusMark(island.status) : icon("user", 12),
      h("strong", {}, name),
    ),
    h(
      "span",
      { class: "island-tile-meta" },
      [...(numbered ? [say("number", { n: island.n })] : []), ...facts].join(" · "),
    ),
  );
}
