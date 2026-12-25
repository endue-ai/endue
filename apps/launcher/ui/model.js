// What the launcher lists, and in which order. Plain data in, plain data out, so it is tested
// without a DOM.

/** Placements that open on the desk itself; edges and overlays are the desk's own chrome. */
const ON_DESK = new Set(["center", "floating"]);
/** How many apps the Recent row holds, and how many the launcher remembers. */
export const RECENT = 6;
export const KEPT = 24;

/**
 * @typedef {{ id: string, name: string, alias?: string, icon?: string, open: boolean,
 *   available: boolean, reason?: string }} Tile
 * @typedef {"daily" | "other"} Kind
 * @typedef {{ kind: Kind, tiles: Tile[] }} Part
 */

/** The parts of the grid, in order: what people open every day, then any other app with a tile. */
export const KINDS = /** @type {const} */ (["daily", "other"]);

/**
 * The apps a person opens by hand, every day (ADR 0829): the grid's first part.
 * @type {readonly string[]}
 */
export const DAILY = [
  "endue.browser",
  "endue.mail",
  "endue.chat",
  "endue.calendar",
  "endue.notes",
  "endue.day",
  "endue.terminal",
  "endue.git-studio",
  "endue.agents",
];

/**
 * Look-alike apps that stand as one tile (ADR 0842): the second app's id to the one whose tile
 * stands for it. The second has no tile while that one has a tile that can open (on or off), and
 * stands where it would otherwise; its name still finds it.
 * @type {Readonly<Record<string, string>>}
 */
export const PAIRS = {
  "endue.git": "endue.git-studio",
  "endue.docker": "endue.docker-studio",
  "endue.local-agents": "endue.agents",
};

/**
 * The apps something else opens (ADR 0829): a viewer comes with its file, and Eris or the desk's
 * settings bring the rest. They have no tile until their name is typed.
 * @type {readonly string[]}
 */
export const TYPED = [
  "endue.sheets",
  "endue.docs",
  "endue.slides",
  "endue.reader",
  "endue.images",
  "endue.player",
  "endue.data",
  "endue.archives",
  "endue.web",
  "endue.computer",
  "endue.system",
  "endue.shortcuts",
  "endue.memory",
  "endue.routines",
  "endue.usage",
  "endue.mac-windows",
  "desk.inspector",
];

/**
 * Where an app stands while nothing is typed: a part of the grid, or none ("typed") for one found
 * by its name. An app neither list names (any community app) is in "other", so it still shows.
 * The second of a pair has no tile while its pair has one in `all` that can open, and stands in
 * its pair's part otherwise.
 * @param {string} id
 * @param {Tile[]} [all]
 * @returns {Kind | "typed"}
 */
export function placeOf(id, all = []) {
  const pair = PAIRS[id];
  if (pair !== undefined) {
    return all.some((t) => t.id === pair && t.available) ? "typed" : placeOf(pair);
  }
  if (DAILY.includes(id)) return "daily";
  return TYPED.includes(id) ? "typed" : "other";
}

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
        // The icon the app names (its manifest's `icon`), as written: the kit knows the desk's set.
        ...(app.manifest?.icon ? { icon: app.manifest.icon } : {}),
        open: ready && app.enabled,
        available: ready,
        ...(ready ? {} : app.error ? { reason: app.error } : {}),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, language, { sensitivity: "base" }));
}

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
 * The grid in parts, each in name order, parts with no app left out. An app found by its name
 * only, or the second of a pair whose pair can open, stands in none.
 * @param {Tile[]} all in name order
 * @returns {Part[]}
 */
export function parts(all) {
  return KINDS.map((kind) => ({
    kind,
    tiles: all.filter((t) => placeOf(t.id, all) === kind),
  })).filter((part) => part.tiles.length > 0);
}

/**
 * How many apps have no tile until their name is typed, the hidden half of a pair among them.
 * @param {Tile[]} all
 */
export const unlisted = (all) => all.filter((t) => placeOf(t.id, all) === "typed").length;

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
