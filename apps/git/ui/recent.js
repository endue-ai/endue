// The repositories opened before, most recent first, kept in the app's store, and the pick that
// offers them when Git: status names no folder. The first is the one the surface showed last, which
// a start of the desk opens again.

const RECENT_KEY = "recent";

/** The last segment of a path: `/Users/me/Project/Desk` → `Desk`. */
export function nameOf(/** @type {string} */ path) {
  const trimmed = path.replace(/\/+$/, "");
  return trimmed.slice(trimmed.lastIndexOf("/") + 1) || trimmed;
}

/**
 * @param {Pick<import("@endue-ai/app-sdk").AppBridge, "call">} bridge
 * @param {() => number} max How many to keep (the recentMax setting).
 * @param {import("./words.js").Say} t
 * @param {(title: string, items: Array<{ id: string, label: string, detail?: string }>, free?: boolean, placeholder?: string) => Promise<string | undefined>} pick
 */
export function createRecent(bridge, max, pick, t) {
  const recentRepos = async () => {
    const kept = await bridge.call("store.get", { key: RECENT_KEY }).catch(() => ({}));
    const value = /** @type {{ value?: unknown }} */ (kept).value;
    return Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
  };
  return {
    /** Put `root` first. @param {string} root */
    remember: async (root) => {
      const list = await recentRepos();
      const next = [root, ...list.filter((path) => path !== root)].slice(0, max());
      await bridge.call("store.set", { key: RECENT_KEY, value: next }).catch(() => {});
    },
    /** The repository opened last, if any. @returns {Promise<string | undefined>} */
    last: async () => (await recentRepos())[0],
    pickRepo: async () => {
      const items = (await recentRepos()).map((p) => ({ id: p, label: nameOf(p), detail: p }));
      return pick(t("recent.which"), items, true, t("recent.example"));
    },
  };
}
