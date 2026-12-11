// Images' words in the desk's language. main.js binds ctx.messages once; any module then draws with
// t() where it shows a text. Nothing here keeps a text, only the lookup.
//
// Three kinds of words cross a module boundary. `Said` and `Coded` are objects made on the page's
// thread: they are worded when read, so they follow a change of language. `Words` is plain data
// ({ id, params }): what a decoder that runs in a worker hands back, since a class instance does
// not survive the copy to the page.

/**
 * @typedef {{ t(id: string, params?: Record<string, string | number>): string, language(): string,
 *   onChange(listener: (language: string) => void): () => void }} Messages
 * @typedef {string | number | Words | { num: number } | { bytes: number }} Param
 * @typedef {{ id: string, params?: Record<string, Param> }} Words
 *   a param is a text, a number, other words, a number to format or a size in bytes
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
const FILLS = /** @type {const} */ ({
  label: "aria-label",
  example: "placeholder",
  tip: "title",
  alt: "alt",
});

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

/** Plain words: what a decoder says, worded by the page with `wording`. */
export const words = (
  /** @type {string} */ id,
  /** @type {Record<string, Param> | undefined} */ params = undefined,
) => (params ? { id, params } : { id });

/** A param as the message takes it. @param {Param} value @returns {string | number} */
function plain(value) {
  if (typeof value !== "object") return value;
  if ("id" in value) return wording(value);
  if ("num" in value) return number(value.num);
  return sizeText(value.bytes);
}
/** @param {Words} said */
export function wording({ id, params }) {
  if (!params) return t(id);
  const plural = typeof params.count === "number" ? { count: params.count } : {};
  return t(id, {
    ...Object.fromEntries(Object.entries(params).map(([key, value]) => [key, plain(value)])),
    ...plural,
  });
}

/** "1.2 MB", "37 bytes", in the desk's language. */
export function sizeText(/** @type {number} */ bytes) {
  if (bytes < 1024)
    return t("size.bytes", { count: bytes, n: number(bytes, { useGrouping: false }) });
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = value < 10 ? 1 : 0;
  return `${number(Number(value.toFixed(digits)), { minimumFractionDigits: digits, useGrouping: false })} ${units[unit]}`;
}

/**
 * A sentence worded when it is read, so it follows the desk's language. `english` is the sentence
 * an agent or a log sees.
 */
export class Said {
  /**
   * @param {string} id
   * @param {Record<string, string | number>} [params]
   * @param {string} [english]
   */
  constructor(id, params = {}, english = "") {
    this.id = id;
    this.params = params;
    this.english = english;
  }
  toString() {
    return t(this.id, this.params);
  }
}

/**
 * A failure a person reads: `message` is English for the desk, an agent or a log; `id` and `params`
 * are what the page words in the desk's language.
 */
export class Coded extends Error {
  /** @param {string} english @param {string} id @param {Record<string, string | number>} [params] */
  constructor(english, id, params = {}) {
    super(english);
    this.name = "Coded";
    this.id = id;
    this.params = params;
  }
  toString() {
    return t(this.id, this.params);
  }
}

/** What to show of a failure: the words of a coded one, else its English message. */
export const text = (/** @type {unknown} */ error) =>
  error instanceof Coded ? error : error instanceof Error ? error.message : String(error);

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
