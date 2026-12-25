// The reader's words in the desk's language. main.js binds ctx.messages once; any module then
// draws with t() where it shows a text. Nothing here keeps a text, only the lookup.
import { caught, worded } from "@endue-ai/ui";

/**
 * @typedef {{ t(id: string, params?: Record<string, string | number>): string, language(): string,
 *   onChange(listener: (language: string) => void): () => void }} Messages
 */

/** @type {Messages} */
let messages = { t: (id) => id, language: () => "en", onChange: () => () => {} };

export const bindWords = (/** @type {Messages} */ next) => {
  messages = next;
};
export const t = (
  /** @type {string} */ id,
  /** @type {Record<string, string | number> | undefined} */ params = undefined,
) => messages.t(id, params);
export const language = () => messages.language();
export const onChange = (/** @type {(language: string) => void} */ listener) =>
  messages.onChange(listener);

/** The attribute each `data-*` of the static page fills; `t` fills the text. */
const FILLS = /** @type {const} */ ({ label: "aria-label", example: "placeholder", tip: "title" });

/**
 * Give every element of `root` its words: `data-t` its text, `data-label` its aria-label,
 * `data-example` its placeholder and `data-tip` its title.
 * @param {ParentNode} root
 */
export function fillWords(root) {
  for (const el of root.querySelectorAll("[data-t]"))
    el.textContent = shortcut(t(/** @type {HTMLElement} */ (el).dataset.t ?? ""));
  for (const [name, attribute] of Object.entries(FILLS))
    for (const el of root.querySelectorAll(`[data-${name}]`))
      el.setAttribute(attribute, shortcut(t(/** @type {HTMLElement} */ (el).dataset[name] ?? "")));
}

/** A number in the desk's language. */
export const number = (
  /** @type {number} */ value,
  /** @type {Intl.NumberFormatOptions | undefined} */ options = undefined,
) => new Intl.NumberFormat(language(), options).format(value);

/**
 * A failure a person reads: `english` is what an agent or a log sees, `id` and `params` what the page
 * words in the desk's language, and `cause` the error it was made of, which says why.
 */
export class Coded extends Error {
  /** @param {string} english @param {string} id @param {Record<string, string | number>} [params] @param {unknown} [cause] */
  constructor(english, id, params = {}, cause = undefined) {
    super(worded(english, cause, "en").message, { cause });
    this.name = "Coded";
    this.id = id;
    this.params = params;
  }
}

/**
 * What the status line says of an error: its own words over why. What the person stopped is no failure.
 * @param {unknown} error @returns {import("@endue-ai/ui").Status}
 */
export function failed(error) {
  if (!(error instanceof Coded)) return caught(error);
  const title = t(error.id, error.params);
  if (error.id === "error.cancelled") return title;
  return error.cause === undefined ? { text: title } : caught(error.cause, title);
}

/** A format's name as a person reads it: "CBZ comic" is the catalog's, the rest are names. */
export function formatName(/** @type {string} */ format) {
  const comic = /^(\w+) comic$/.exec(format);
  if (comic) return t("format.comic", { kind: comic[1] ?? "" });
  return format === "Unknown" ? t("format.unknown") : format;
}

/**
 * A shortcut hint in this computer's keys: the catalogs write Mod+, which is ⌘ on a Mac (with ⇧ for
 * Shift) and Ctrl+ elsewhere. A text without Mod+ comes back as it is.
 * @param {string} text
 * @param {string} [platform] navigator.platform
 */
export function shortcut(text, platform = globalThis.navigator?.platform ?? "") {
  if (!text.includes("Mod+")) return text;
  if (!/^(Mac|iPhone|iPad)/.test(platform)) return text.replaceAll("Mod+", "Ctrl+");
  return text.replaceAll("Mod+Shift+", "⇧⌘").replaceAll("Mod+", "⌘");
}
