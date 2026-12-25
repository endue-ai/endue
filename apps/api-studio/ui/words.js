// The studio's words in the desk's language. main.js hands over `ctx.messages` once; every module
// then reads its texts here when it draws them, never when it loads (the catalogs are not in yet).

/** @typedef {Record<string, string | number>} Params */
/** @typedef {{ t(id: string, params?: Params): string, language(): string }} Messages */

/** @type {Messages | undefined} */
let messages;

/** @param {Messages} from */
export function useMessages(from) {
  messages = from;
}

/** A message by id; the id itself when no catalog is in. @param {string} id @param {Params} [params] */
export const t = (id, params) => messages?.t(id, /** @type {any} */ (params)) ?? id;

/** The language the page speaks now, for Intl. */
export const language = () => messages?.language() ?? "en";

/** @param {number} value @param {Intl.NumberFormatOptions} [options] */
export const number = (value, options) => new Intl.NumberFormat(language(), options).format(value);

/** @param {number | Date} value @param {Intl.DateTimeFormatOptions} [options] */
export const date = (value, options) => new Intl.DateTimeFormat(language(), options).format(value);
