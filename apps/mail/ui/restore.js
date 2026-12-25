// What the app starts from: the settings in force, the drafts and answers the store kept, and the
// place the person left (mailbox, account, selected thread), which it returns.
import { blank } from "./compose.js";
import { mailboxOf } from "./model.js";
import { addressList, asArgs, asString, DEFAULTS } from "./state.js";

const VIEW_KEY = "view";
export const DRAFTS_KEY = "drafts";
export const ANSWERS_KEY = "answers";
export { VIEW_KEY };

/**
 * Read the settings and the store into `state`.
 * @param {{ bridge: import("@endue-ai/app-sdk").AppContext["bridge"], settings: import("@endue-ai/app-sdk").AppContext["settings"], state: import("./state.js").State }} deps
 * @returns {Promise<Record<string, unknown>>} the saved place
 */
export async function restore({ bridge, settings, state: s }) {
  const init = await bridge.call("init.get", {}).catch(() => ({ settings: {} }));
  const setting = async (/** @type {keyof typeof DEFAULTS} */ name) =>
    (await settings.get(name).catch(() => undefined)) ??
    /** @type {Record<string, unknown> | undefined} */ (init.settings)?.[`endue.mail.${name}`] ??
    DEFAULTS[name];
  const size = Number(await setting("page"));
  s.page = Number.isInteger(size) && size > 0 && size <= 500 ? size : DEFAULTS.page;
  s.conf = {
    notify: (await setting("notify")) !== false,
    markRead: asString(await setting("mark-read")) ?? DEFAULTS["mark-read"],
    signature: asString(await setting("signature")) ?? "",
    addresses: addressList(await setting("addresses")),
  };
  const read = async (/** @type {string} */ key) =>
    /** @type {{ value?: unknown }} */ (await bridge.call("store.get", { key }).catch(() => ({})))
      .value;
  const saved = asArgs(await read(VIEW_KEY));
  const drafts = await read(DRAFTS_KEY);
  // A blank draft an earlier version kept (opened and closed empty) is not shown.
  s.drafts = /** @type {import("./compose.js").Draft[]} */ (
    (Array.isArray(drafts) ? drafts : []).filter(
      (d) => d && typeof d === "object" && typeof d.id === "string" && !blank(d, s.conf.signature),
    )
  );
  s.answers = /** @type {typeof s.answers} */ (asArgs(await read(ANSWERS_KEY)));
  const box = mailboxOf(asString(saved.mailbox) ?? "");
  if (box) s.mailboxId = box.id;
  return saved;
}

/**
 * A setting changed while the app is open: put it in the state `s`.
 * @param {{ key: string, value?: unknown }} change
 * @param {import("./state.js").State} s
 */
export function changed({ key: name, value }, s) {
  if (name === "notify" && typeof value === "boolean") s.conf.notify = value;
  if (name === "mark-read" && typeof value === "string") s.conf.markRead = value;
  if (name === "signature" && typeof value === "string") s.conf.signature = value;
  if (name === "addresses") s.conf.addresses = addressList(value);
  if (name === "page" && Number.isInteger(value) && Number(value) > 0) s.page = Number(value);
}
