// The inspector's sections and where each comes from: the core's bridge methods (cmd.recent,
// perm.list, app.list, app.stats) and the runtime's desk.inspect.open for what only it knows
// (the render tree, surfaces and buffers, settings by layer). Export JSON and `desk inspect` print
// the same text (crates/desk-cli/src/remote/inspect.rs): keys sorted, two spaces.

/**
 * @typedef {"tree" | "surfaces" | "commands" | "grants" | "settings" | "apps" | "calls"} Section
 * @typedef {import("@endue-ai/bridge").AppInfo} AppInfo
 * @typedef {{ call: import("@endue-ai/app-sdk").AppBridge["call"],
 *   run(id: string, args: Record<string, unknown>): Promise<unknown> }} Sources
 */

/** @type {readonly Section[]} */
export const SECTIONS = ["tree", "surfaces", "commands", "grants", "settings", "apps", "calls"];

/** The ids of the words of each section: its tab, and what a sentence calls it. */
/** @type {Record<Section, { tab: string, part: string }>} */
export const WORDS = {
  tree: { tab: "section.tree", part: "part.tree" },
  surfaces: { tab: "section.surfaces", part: "part.surfaces" },
  commands: { tab: "section.commands", part: "part.commands" },
  grants: { tab: "section.grants", part: "part.grants" },
  settings: { tab: "section.settings", part: "part.settings" },
  apps: { tab: "section.apps", part: "part.apps" },
  calls: { tab: "section.calls", part: "part.calls" },
};

/** The sections the runtime answers. Each read is a command invocation, so they refresh less often. */
export const RUNTIME = new Set(["tree", "surfaces", "settings"]);
export const INSPECT = "desk.inspect.open";
const MANAGE = /** @type {const} */ ({ permission: "perm:manage" });
const APPS = /** @type {const} */ ({ permission: "app:manage" });

/**
 * One section's data, as `desk inspect <section>` prints it under the section's name.
 * @param {Section} section
 * @param {Sources} sources
 * @returns {Promise<unknown>}
 */
export async function fetchSection(section, { call, run }) {
  switch (section) {
    case "commands":
      return (await call("cmd.recent", { scope: MANAGE })).invocations;
    case "grants":
      return (await call("perm.list", { scope: MANAGE })).grants;
    case "apps":
      return (await call("app.list", { scope: APPS })).apps.map(appState);
    case "calls":
      return call("app.stats", { scope: MANAGE });
    default:
      return run(INSPECT, { section });
  }
}

/**
 * An app and its state: on or off, autoload, and quarantined or not responding only when
 * app.list says so (#271, #272).
 * @param {AppInfo & { quarantined?: boolean, notResponding?: boolean }} info
 */
export function appState(info) {
  const manifest = info.manifest;
  return {
    id: info.id,
    ...(manifest?.name ? { name: manifest.name } : {}),
    ...(manifest?.kind ? { kind: manifest.kind } : {}),
    ...(manifest?.version ? { version: manifest.version } : {}),
    state: info.enabled ? "on" : "off",
    autoload: manifest?.autoload === true,
    builtIn: info.builtIn,
    status: info.status,
    ...(info.error ? { error: info.error } : {}),
    ...("quarantined" in info ? { quarantined: info.quarantined } : {}),
    ...("notResponding" in info ? { notResponding: info.notResponding } : {}),
  };
}

/**
 * The value with every object's keys sorted.
 * @param {unknown} value
 * @returns {unknown}
 */
export function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value === null || typeof value !== "object") return value;
  const object = /** @type {Record<string, unknown>} */ (value);
  return Object.fromEntries(
    Object.keys(object)
      .sort()
      .map((key) => [key, sortKeys(object[key])]),
  );
}

/**
 * Sections as `{ "<section>": data }`, the text Export JSON shows and `desk inspect` prints.
 * @param {Partial<Record<Section, unknown>>} sections
 */
export function exported(sections) {
  return JSON.stringify(sortKeys(sections), null, 2);
}
