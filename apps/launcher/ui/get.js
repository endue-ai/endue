// The launcher's third part, "Get more apps" (ADR 0866): made only from desk.apps.official's answer,
// the official apps the build's own catalog holds. Never from app.list's names or a market. Plain
// data in, plain data out, so it is tested without a DOM.
import { matching } from "./model.js";

/** The Browse tile's id: no app's, since an app id holds a dot. */
export const BROWSE = "market";
/** An app id as the answer may carry it (specs/app/v0: lowercase, at least one dot). */
const APP_ID = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/u;

/**
 * @typedef {{ id: string, name: string, icon?: string, groups: string[], installed: boolean }} Official
 * @typedef {{ id: string, name: string, apps: string[] }} Group
 * @typedef {{ apps: Official[], groups: Group[] }} Offer
 * @typedef {import("./model.js").Tile & { get: "app" | "group" | "browse", group?: string,
 *   count?: number }} GetTile
 */

const isText = (/** @type {unknown} */ value) => typeof value === "string" && value.trim() !== "";
const isTexts = (/** @type {unknown} */ value) =>
  Array.isArray(value) && value.every((v) => typeof v === "string");

/**
 * desk.apps.official's answer as an offer; anything else (an older runtime's silence, a failure) is
 * none. An entry that is not an official app as the runtime says it is dropped.
 * @param {unknown} said
 * @returns {Offer | undefined}
 */
export function officialOf(said) {
  const { apps, groups } = /** @type {{ apps?: unknown, groups?: unknown }} */ (said ?? {});
  if (!Array.isArray(apps) || !Array.isArray(groups)) return undefined;
  return {
    apps: apps
      .filter(
        (a) =>
          typeof a?.id === "string" &&
          APP_ID.test(a.id) &&
          isText(a.name) &&
          isTexts(a.groups) &&
          typeof a.installed === "boolean",
      )
      .map((a) => ({
        id: a.id,
        name: a.name.trim(),
        ...(isText(a.icon) ? { icon: a.icon } : {}),
        groups: a.groups,
        installed: a.installed,
      })),
    groups: groups
      .filter((g) => isText(g?.id) && isText(g.name) && isTexts(g.apps))
      .map((g) => ({ id: g.id, name: g.name.trim(), apps: g.apps })),
  };
}

/** @param {string} id @param {string} name @param {Partial<GetTile>} more @returns {GetTile} */
const tile = (id, name, more) => ({
  id,
  name,
  open: false,
  available: true,
  get: "app",
  ...more,
});

/**
 * Every official app that is not installed, by name: not installed as the answer says, and not an
 * app the launcher lists either.
 * @param {Offer | undefined} offer
 * @param {import("./model.js").Tile[]} all the installed apps' tiles
 * @param {string} [language]
 * @returns {GetTile[]}
 */
export function toGet(offer, all, language = "en") {
  const listed = new Set(all.map((t) => t.id));
  return (offer?.apps ?? [])
    .filter((app) => !app.installed && !listed.has(app.id))
    .map((app) => tile(app.id, app.name, app.icon ? { icon: app.icon } : {}))
    .sort((a, b) => a.name.localeCompare(b.name, language, { sensitivity: "base" }));
}

/**
 * The part, with nothing typed: each group that holds an app to get, saying how many, in the
 * answer's order; then each app to get that is in no group with a tile, by name; then Browse.
 * @param {Offer | undefined} offer
 * @param {import("./model.js").Tile[]} all the installed apps' tiles
 * @param {string} browse the Browse tile's name
 * @param {string} [language]
 * @returns {GetTile[]}
 */
export function getPart(offer, all, browse, language = "en") {
  const apps = toGet(offer, all, language);
  const ids = new Set(apps.map((t) => t.id));
  /** The apps a group's tile counts: they have no tile of their own. */
  const grouped = new Set();
  const groups = (offer?.groups ?? []).flatMap((g) => {
    const held = new Set(g.apps.filter((id) => ids.has(id)));
    if (held.size === 0) return [];
    for (const id of held) grouped.add(id);
    return [tile(`group:${g.id}`, g.name, { get: "group", group: g.id, count: held.size })];
  });
  return [
    ...groups,
    ...apps.filter((t) => !grouped.has(t.id)),
    tile(BROWSE, browse, { get: "browse", icon: "bag" }),
  ];
}

/**
 * What is typed, found: the installed apps first, as the launcher finds them, then the official
 * apps to get, in a group or not.
 * @param {import("./model.js").Tile[]} all
 * @param {Offer | undefined} offer
 * @param {string} typed
 * @param {string} [language]
 * @returns {Array<import("./model.js").Tile | GetTile>}
 */
export const searched = (all, offer, typed, language = "en") => [
  ...matching(all, typed),
  ...matching(toGet(offer, all, language), typed),
];
