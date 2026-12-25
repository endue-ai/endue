// Ways on the person's iPhone that worked (ADR 0954): what they asked for, the app, and the steps by
// their words, so the next time she takes them at once. Kept in the app's settings on this computer.

/** @typedef {{ get(key: string): Promise<unknown>, set(key: string, value: unknown): Promise<unknown> }} Settings */
/** @typedef {Record<string, unknown>} Step */
/** @typedef {{ app: string, for: string, steps: Step[] }} Way */

export const WAYS = "phone-ways";
/** The most ways kept, the newest first, and the most told of one app. */
const MOST = 40;
const TOLD = 5;

const isWay = (/** @type {any} */ way) =>
  typeof way?.app === "string" && typeof way.for === "string" && Array.isArray(way.steps);

/** What was typed is the person's own words. */
const typed = (/** @type {Step} */ step) => step.type !== undefined;

/** @param {Settings} settings */
export function createWays(settings) {
  const all = async () => {
    const kept = await settings.get(WAYS).catch(() => undefined);
    return /** @type {Way[]} */ (Array.isArray(kept) ? kept.filter(isWay) : []);
  };
  const same = (/** @type {string} */ a, /** @type {string} */ b) =>
    a.trim().toLowerCase() === b.trim().toLowerCase();
  return {
    /** The newest ways in `app`, as she is told of them. @param {string} app */
    async of(app) {
      const ways = (await all()).filter((way) => same(way.app, app)).slice(0, TOLD);
      return ways.map((way) => ({ for: way.for, steps: way.steps }));
    },
    /** Keep `way` in the place of one for the same; none without a step, or with something typed. */
    async keep(/** @type {Way} */ way) {
      if (way.steps.length === 0 || way.steps.some(typed)) return;
      const others = (await all()).filter((w) => !(same(w.app, way.app) && same(w.for, way.for)));
      await settings.set(WAYS, [way, ...others].slice(0, MOST)).catch(() => {});
    },
  };
}
