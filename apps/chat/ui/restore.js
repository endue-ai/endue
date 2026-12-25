// What the chat app reads as it starts, before it answers a command (untilRead): the settings, the
// drafts, the messages saved for later, and the place the person left, which it returns.
import { quickReactions } from "./emoji.js";
import { filterOf, layoutOf } from "./query.js";
import {
  asArgs,
  asString,
  asStrings,
  DEFAULTS,
  DENSITIES,
  NOTIFY,
  pageOf,
  SAVED_MAX,
} from "./state.js";
import { MAX_COLUMNS } from "./timeline.js";
import { DRAFTS_KEY } from "./writing.js";

export const VIEW_KEY = "view";
export const SAVED_KEY = "saved";

/**
 * Read the settings and the store into `state`.
 * @param {{ bridge: import("@endue-ai/app-sdk").AppContext["bridge"], settings: import("@endue-ai/app-sdk").AppContext["settings"], state: ReturnType<typeof import("./state.js").initialState> }} deps
 * @returns {Promise<Record<string, unknown>>} the saved place
 */
export async function restore({ bridge, settings, state: s }) {
  const init = await bridge.call("init.get", {}).catch(() => ({ settings: {} }));
  const setting = async (/** @type {keyof typeof DEFAULTS} */ name) =>
    (await settings.get(name).catch(() => undefined)) ??
    /** @type {Record<string, unknown> | undefined} */ (init.settings)?.[`endue.chat.${name}`] ??
    DEFAULTS[name];
  const notify = String(await setting("notify"));
  const density = String(await setting("density"));
  s.conf = {
    page: pageOf(await setting("page")),
    notify: NOTIFY.includes(notify) ? notify : DEFAULTS.notify,
    markRead: asString(await setting("mark-read")) ?? DEFAULTS["mark-read"],
    enterSends: (await setting("enter-sends")) !== false,
    density: DENSITIES.includes(density) ? density : DEFAULTS.density,
    quick: quickReactions(await setting("quick-reactions")),
  };
  const read = async (/** @type {string} */ key) =>
    /** @type {{ value?: unknown }} */ (await bridge.call("store.get", { key }).catch(() => ({})))
      .value;
  const saved = asArgs(await read(VIEW_KEY));
  s.layout = layoutOf(saved.layout)?.id ?? "conversation";
  s.filter = filterOf(saved.filter)?.id ?? "all";
  s.platform = asString(saved.platform) ?? null;
  s.pinned = asStrings(saved.pinned).slice(0, MAX_COLUMNS);
  const drafts = asArgs(await read(DRAFTS_KEY));
  s.drafts = Object.fromEntries(
    Object.entries(drafts).filter(([, v]) => typeof v === "string" && v !== ""),
  );
  s.saved = asStrings(await read(SAVED_KEY)).slice(0, SAVED_MAX);
  return saved;
}
