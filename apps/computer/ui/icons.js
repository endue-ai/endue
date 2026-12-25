// Apps' icons and the names the person sees, from computer.apps.icons (ADR 0924), kept while the
// page lives: each app is asked for once, one the desk cannot find is remembered as having none,
// and a redraw asks nothing again. A desk that gives no icons (anything but macOS today) leaves
// every app on the page's own mark.

const SEE = { permission: "computer:see" };
/** An icon's side in points; the picture has twice the pixels. */
export const SIDE = 24;
/** The most apps one call asks for. */
const BATCH = 64;

/**
 * @typedef {{ src: string, name: string, bundleId: string }} Icon
 * @typedef {(method: string, params: unknown) => Promise<any>} Call
 */

/** @param {Call} call */
export function createIcons(call) {
  /** @type {Map<string, Icon | null>} by the app as asked for and by its bundle id */
  const known = new Map();
  return {
    /**
     * Ask for the icons of the apps (bundle ids or names) not asked for yet. Answers whether any new
     * icon came, so the page draws again only then.
     * @param {Array<string | undefined | null>} apps
     */
    async want(apps) {
      const fresh = [...new Set(apps.filter((app) => app && !known.has(app)))];
      if (fresh.length === 0) return false;
      for (const app of fresh) known.set(/** @type {string} */ (app), null);
      let came = false;
      for (let at = 0; at < fresh.length; at += BATCH) {
        const apps = fresh.slice(at, at + BATCH);
        const told = await call("computer.apps.icons", { apps, size: SIDE, scope: SEE }).catch(
          () => undefined,
        );
        for (const icon of told?.icons ?? []) {
          const entry = {
            src: `data:${icon.mediaType};base64,${icon.image}`,
            name: icon.name,
            bundleId: icon.bundleId,
          };
          known.set(icon.app, entry);
          known.set(icon.bundleId, entry);
          came = true;
        }
      }
      return came;
    },
    /** The icon of `app`, once it came. @param {string} app @returns {Icon | undefined} */
    of: (app) => known.get(app) ?? undefined,
  };
}
