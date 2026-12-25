// How Eris's island reaches the desk and finds its words (`hud.js`). The page has no bridge: each
// thing it asks goes to the shell as a `hud_*` command for its own window, and it reads the app's
// catalogs itself.

/**
 * @typedef {(id: string, params?: Record<string, string | number>) => string} Say
 * @typedef {{ t: Say, load(language: string): Promise<void>, language(): string }} Words
 * @typedef {(cmd: string, args?: Record<string, unknown>) => void} Send
 */

/**
 * The desk's side: each command goes as a call the shell answers for the HUD's window alone.
 * @param {Window & { __deskNative?: { send(text: string): void } }} win
 * @returns {Send}
 */
export function nativeSend(win) {
  let id = 0;
  return (cmd, args = {}) => win.__deskNative?.send(JSON.stringify({ id: ++id, cmd, args }));
}

/**
 * The HUD's words: the app's catalogs beside the page (`../messages`), in the language its URL
 * names (`?lang=`), else English. The page has no bridge, so it reads them itself.
 * @param {{ search: string }} where `window.location`
 * @returns {Promise<Words>}
 */
export async function wordsOf(where) {
  /** @type {Record<string, Record<string, any>>} */
  const catalogs = {};
  const load = async (/** @type {string} */ language) => {
    for (const name of new Set(["en", language]))
      if (!catalogs[name])
        catalogs[name] = await fetch(`../messages/${name}.json`)
          .then((r) => r.json())
          .catch(() => ({}));
  };
  let language = new URLSearchParams(where.search).get("lang") || "en";
  await load(language);
  return {
    load: async (next) => {
      await load(next);
      language = next;
    },
    language: () => language,
    t: (id, params = {}) => {
      const from = catalogs[language]?.[id] === undefined ? "en" : language;
      const message = String(catalogs[from]?.[id] ?? id);
      return message.replace(/\{(\w+)\}/g, (_, key) => String(params[key] ?? ""));
    },
  };
}
