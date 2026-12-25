// Which apps the dock shows, and how. Plain data in, plain data out, so it is tested without a DOM.

/** Placements that open on the desk itself; edges and overlays are the desk's own chrome. */
const ON_DESK = new Set(["center", "floating"]);

/**
 * @typedef {{ id: string, name: string, initial: string, open: boolean, available: boolean,
 *   reason?: string }} Tile
 */

/**
 * One tile per UI app that opens on the desk, in app.list order. A failed app keeps its
 * tile, unavailable, so people see why it is missing; without a manifest nothing says where it opens.
 * @param {import("@endue-ai/bridge").AppInfo[]} apps
 * @returns {Tile[]}
 */
export function tiles(apps) {
  return apps.filter(opensOnDesk).map((app) => {
    const name = app.manifest?.name || app.id;
    const ready = app.status === "ready";
    return {
      id: app.id,
      name,
      initial: ([...name][0] ?? "?").toUpperCase(),
      open: ready && app.enabled,
      available: ready,
      ...(ready ? {} : { reason: app.error ?? "failed" }),
    };
  });
}

/** @param {import("@endue-ai/bridge").AppInfo} app */
function opensOnDesk(app) {
  const manifest = app.manifest;
  if (manifest?.kind !== "ui") return false;
  const placement = manifest.surfaces?.[0]?.placement;
  return placement === undefined || ON_DESK.has(placement);
}
