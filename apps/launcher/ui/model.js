// What the launcher lists, and in which order. Plain data in, plain data out, so it is tested
// without a DOM.

/** Placements that open on the desk itself; edges and overlays are the desk's own chrome. */
const ON_DESK = new Set(["center", "floating"]);
/** How many apps the Recent row holds, and how many the launcher remembers. */
export const RECENT = 6;
export const KEPT = 24;

/**
 * @typedef {{ id: string, name: string, alias?: string, initial: string, icon?: string,
 *   open: boolean, available: boolean, reason?: string }} Tile
 * @typedef {"daily" | "make" | "dev" | "agents" | "system" | "other"} Kind
 * @typedef {{ kind: Kind, tiles: Tile[] }} Part
 */

/** The parts of the grid, in order: what people use every day first, apps of no part last. */
export const KINDS = /** @type {const} */ (["daily", "make", "dev", "agents", "system", "other"]);

/**
 * Which part a built-in app belongs to. An app not named here (any community app) is in "other",
 * so it still shows, after the desk's own.
 * @type {Record<string, Kind>}
 */
const KIND = {
  "endue.browser": "daily",
  "endue.day": "daily",
  "endue.mail": "daily",
  "endue.chat": "daily",
  "endue.calendar": "daily",
  "endue.notes": "daily",
  "endue.docs": "daily",
  "endue.sheets": "daily",
  "endue.slides": "daily",
  "endue.projects": "daily",
  "endue.explorer": "make",
  "endue.images": "make",
  "endue.image-studio": "make",
  "endue.player": "make",
  "endue.reader": "make",
  "endue.archives": "make",
  "endue.data": "make",
  "endue.social-studio": "make",
  "endue.terminal": "dev",
  "endue.git": "dev",
  "endue.git-studio": "dev",
  "endue.docker": "dev",
  "endue.docker-studio": "dev",
  "endue.api-studio": "dev",
  "endue.database": "dev",
  "endue.ports": "dev",
  "endue.network": "dev",
  "endue.traffic": "dev",
  "endue.android-emulator": "dev",
  "endue.eris": "agents",
  "endue.agents": "agents",
  "endue.local-agents": "agents",
  "endue.local-models": "agents",
  "endue.memory": "agents",
  "endue.knowledge": "agents",
  "endue.routines": "agents",
  "endue.shortcuts": "agents",
  "desk.fleet": "agents",
  "endue.system": "system",
  "endue.computer": "system",
  "endue.screens": "system",
  "endue.usage": "system",
  "endue.system-map": "system",
  "endue.web": "system",
  "desk.inspector": "system",
  "endue.astronomy": "system",
};

/** @param {string} id @returns {Kind} */
export const kindOf = (id) => KIND[id] ?? "other";

/**
 * One tile per UI app that opens on the desk, by name, temporary ones left out. A failed app keeps
 * its tile, unavailable, so people see why it is missing. The launcher itself has none. An app goes
 * by the name its window carries in the desk's language when the desk said it (`names`), and can
 * still be found by its manifest's name, so "Notes" finds 메모.
 * @param {import("@endue-ai/bridge").AppInfo[]} apps
 * @param {string} [self] the launcher's own id
 * @param {string} [language]
 * @param {Record<string, string>} [names] by app id, in the desk's language
 * @returns {Tile[]}
 */
export function tiles(apps, self = "endue.launcher", language = "en", names = {}) {
  // A temporary app (an Eris sketch, ADR 0807) is not one the person keeps.
  return apps
    .filter((app) => app.id !== self && !app.temporary && opensOnDesk(app))
    .map((app) => {
      const written = app.manifest?.name || app.id;
      const name = names[app.id]?.trim() || written;
      const ready = app.status === "ready";
      return {
        id: app.id,
        name,
        ...(name === written ? {} : { alias: written }),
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
 * The tiles whose name, manifest name or id holds what was typed: names that start with it first,
 * then names that hold it, then ids. Nothing typed keeps them all, in order.
 * @param {Tile[]} all
 * @param {string} typed
 */
export function matching(all, typed) {
  const q = typed.trim().toLowerCase();
  if (q === "") return all;
  const rank = (/** @type {Tile} */ t) => {
    const names = [t.name, t.alias ?? ""].map((n) => n.toLowerCase());
    if (names.some((n) => n.startsWith(q))) return 0;
    if (names.some((n) => n.includes(q))) return 1;
    return t.id.toLowerCase().includes(q) ? 2 : 3;
  };
  return all.filter((t) => rank(t) < 3).sort((a, b) => rank(a) - rank(b));
}

/**
 * The grid in parts by what the apps are for, each in name order, parts with no app left out.
 * @param {Tile[]} all in name order
 * @returns {Part[]}
 */
export function parts(all) {
  return KINDS.map((kind) => ({ kind, tiles: all.filter((t) => kindOf(t.id) === kind) })).filter(
    (part) => part.tiles.length > 0,
  );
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
