// What the launcher lists, and in which order. Plain data in, plain data out, so it is tested
// without a DOM.

/** Placements that open on the desk itself; edges and overlays are the desk's own chrome. */
const ON_DESK = new Set(["center", "floating"]);
/** How many apps the Recent row holds, and how many the launcher remembers. */
export const RECENT = 6;
export const KEPT = 24;

/**
 * @typedef {{ id: string, name: string, english?: string, initial: string, icon?: string,
 *   open: boolean, available: boolean, reason?: string }} Tile
 */

/**
 * One tile per UI app that opens on the desk, temporary ones left out: by the title its window has
 * in the desk's language (the desk answers app.list in it), with the manifest's English name besides
 * when that differs. A failed app keeps its tile, unavailable, so people see why it is missing. The
 * launcher itself has none.
 * @param {import("@endue-ai/bridge").AppInfo[]} apps
 * @param {string} [self] the launcher's own id
 * @returns {Tile[]}
 */
export function tiles(apps, self = "endue.launcher", language = "en") {
  // A temporary app (an Eris sketch, ADR 0807) is not one the person keeps.
  return apps
    .filter((app) => app.id !== self && !app.temporary && opensOnDesk(app))
    .map((app) => {
      const english = app.manifest?.name;
      const name = app.manifest?.surfaces?.[0]?.title || english || app.id;
      const ready = app.status === "ready";
      return {
        id: app.id,
        name,
        ...(english && english !== name ? { english } : {}),
        initial: initialsOf(name),
        // The icon the app names (its manifest's `icon`), as written: the view knows the desk's set.
        ...(app.manifest?.icon ? { icon: app.manifest.icon } : {}),
        open: ready && app.enabled,
        available: ready,
        ...(ready ? {} : app.error ? { reason: app.error } : {}),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, language, { sensitivity: "base" }));
}

/**
 * The letters a tile shows for an app that names no icon: one for a one-word name, two for more,
 * so Git and Git Studio differ (SH-08).
 */
export const initialsOf = (/** @type {string} */ name) =>
  name
    .split(/\s+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0] ?? "")
    .join("")
    .toUpperCase() || "?";

/** @param {import("@endue-ai/bridge").AppInfo} app */
function opensOnDesk(app) {
  const manifest = app.manifest;
  if (manifest?.kind !== "ui") return false;
  const placement = manifest.surfaces?.[0]?.placement;
  return placement === undefined || ON_DESK.has(placement);
}

/**
 * The tiles whose name, English name or id holds what was typed: names that start with it first,
 * then names that hold it, then English names, then ids. Nothing typed keeps them all, in order.
 * @param {Tile[]} all
 * @param {string} typed
 */
export function matching(all, typed) {
  const q = typed.trim().toLowerCase();
  if (q === "") return all;
  const rank = (/** @type {Tile} */ t) => {
    const name = t.name.toLowerCase();
    if (name.startsWith(q)) return 0;
    if (name.includes(q)) return 1;
    if (t.english?.toLowerCase().includes(q)) return 2;
    return t.id.toLowerCase().includes(q) ? 3 : 4;
  };
  return all.filter((t) => rank(t) < 4).sort((a, b) => rank(a) - rank(b));
}

/**
 * The Recent row: the apps opened from here lately that are still installed, newest first.
 * @param {Tile[]} all
 * @param {unknown} kept the ids as stored
 */
export function recent(all, kept) {
  const ids = Array.isArray(kept) ? kept.filter((id) => typeof id === "string") : [];
  return ids
    .map((id) => all.find((t) => t.id === id))
    .filter((t) => t !== undefined)
    .slice(0, RECENT);
}

/**
 * The ids to keep once `id` was opened: it first, each once, at most KEPT.
 * @param {unknown} kept
 * @param {string} id
 */
export function opened(kept, id) {
  const ids = Array.isArray(kept) ? kept.filter((k) => typeof k === "string" && k !== id) : [];
  return [id, ...ids].slice(0, KEPT);
}

/**
 * The tile the selection moves to from `from` by one step in a grid `columns` wide: left and
 * right through the tiles in order, up and down by a row, staying where there is no tile.
 * @param {number} count how many tiles
 * @param {number} from
 * @param {"left" | "right" | "up" | "down"} step
 * @param {number} columns
 */
export function moved(count, from, step, columns) {
  if (count === 0) return 0;
  const by = { left: -1, right: 1, up: -Math.max(1, columns), down: Math.max(1, columns) }[step];
  const to = from + by;
  return to < 0 || to >= count ? from : to;
}
