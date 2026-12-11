// The reader's words in the desk's language. main.js binds ctx.messages once; any module then
// draws with t() where it shows a text. Nothing here keeps a text, only the lookup.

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
 * A failure a person reads: `english` is what the desk, an agent or a log sees, `id` and `params`
 * what the page words in the desk's language.
 */
export class Coded extends Error {
  /** @param {string} english @param {string} id @param {Record<string, string | number>} [params] */
  constructor(english, id, params = {}) {
    super(english);
    this.name = "Coded";
    this.id = id;
    this.params = params;
  }
}

/** What a person reads of an error: its own words when it has them, else what it said. */
export const failed = (/** @type {any} */ error) =>
  error instanceof Coded ? t(error.id, error.params) : String(error?.message ?? error);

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
