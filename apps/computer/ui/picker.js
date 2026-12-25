// Choosing the apps Eris may operate by their names and icons (ADR 0123, ADR 0924): the words typed
// find installed apps by any name they go by (computer.apps.installed), and with no words the apps
// running now are offered. An app already chosen, and the desk itself, are not offered again.

const SEE = { permission: "computer:see" };
/** The most apps offered at once. */
export const OFFERED = 8;

/**
 * @typedef {{ name: string, bundleId: string, running: boolean }} Offered
 * @typedef {(method: string, params: unknown) => Promise<any>} Call
 */

/**
 * The apps to offer for `words`, leaving out `chosen` and `own` (the desk's bundle id).
 * @param {Call} call @param {string} words @param {string[]} chosen @param {string | null} own
 * @returns {Promise<Offered[]>}
 */
export async function offered(call, words, chosen, own) {
  const name = words.trim();
  /** @type {Offered[]} */
  let apps;
  if (name) {
    const found = await call("computer.apps.installed", { name, limit: 20, scope: SEE });
    apps = found.apps;
  } else {
    const { apps: running } = await call("computer.apps.list", { scope: SEE });
    apps = running
      .filter((/** @type {any} */ app) => app.regular && app.bundleId)
      .map((/** @type {any} */ app) => ({ name: app.name, bundleId: app.bundleId, running: true }))
      .sort((/** @type {Offered} */ a, /** @type {Offered} */ b) => a.name.localeCompare(b.name));
  }
  const left = (/** @type {Offered} */ app) =>
    !chosen.includes(app.bundleId) && app.bundleId !== own;
  return apps.filter(left).slice(0, OFFERED);
}
