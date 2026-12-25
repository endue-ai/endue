// The app's words in the desk's language. main.js hands over `ctx.messages` once; the page's modules
// read their texts here when they draw them, never when they load, and the worker never.

/** @typedef {import("./said.js").Said} Said */
/** @typedef {Record<string, string | number>} Params */

/** @type {{ t(id: string, params?: Params): string, language(): string } | undefined} */
let messages;

/** @param {NonNullable<typeof messages>} from */
export function useMessages(from) {
  messages = from;
}

export const language = () => messages?.language() ?? "en";

/** @param {string} id @param {Params} [params] */
export const t = (id, params) => messages?.t(id, params) ?? id;

/** @param {number} value @param {Intl.NumberFormatOptions} [options] */
export const number = (value, options) => new Intl.NumberFormat(language(), options).format(value);

/** The formats whose name is not the same in every language, by what formats.js calls them. */
const FORMATS = {
  Text: "format.text",
  "Property list (XML)": "format.plist",
  "Property list (binary)": "format.bplist",
  "Java properties": "format.properties",
  "Terraform variables (HCL)": "format.tfvars",
};
/** The types a value's badge names that are words, not names. */
const TAGS = {
  "array of tables": "tag.tables",
  "local date": "tag.date",
  "local time": "tag.time",
  "local date-time": "tag.dateTime",
  "offset date-time": "tag.offset",
  set: "tag.set",
  "ordered set": "tag.orderedSet",
  expression: "tag.expression",
  template: "tag.template",
  code: "tag.code",
  "code with scope": "tag.scope",
  symbol: "tag.symbol",
  timestamp: "tag.timestamp",
  simple: "tag.simple",
};

/** @param {Record<string, string>} table @param {string} name */
const named = (table, name) => (Object.hasOwn(table, name) ? t(table[name]) : name);
/** @param {string} label */
export const formatName = (label) => named(FORMATS, label);
/** @param {string} tag */
export const tagName = (tag) => named(TAGS, tag);

/** @param {string} name @param {any} value */
const param = (name, value) => {
  if (name === "format") return formatName(value);
  if (Array.isArray(value)) return value.reduce((a, b) => t("list.or", { a, b }));
  return value !== null && typeof value === "object" ? wording(value) : value;
};

/**
 * The text of what Data says, or of what a program said. A `{count}` is there as `{number}` too,
 * with its thousands apart.
 * @param {string | Error | Said} what
 * @returns {string}
 */
export function wording(what) {
  if (typeof what === "string") return what;
  const { id, params = {}, message = "" } = /** @type {{ said?: Said }} */ (what).said ?? what;
  if (!id) return message;
  const values = Object.entries(params).map(([name, value]) => [name, param(name, value)]);
  if ("count" in params) values.push(["number", number(params.count)]);
  return t(id, Object.fromEntries(values));
}

/** @param {number} count of bytes */
export function size(count) {
  const bytes = wording({ id: "count.bytes", params: { count } });
  const [id, unit] =
    count < 2 ** 20
      ? ["size.kb", 2 ** 10]
      : count < 2 ** 30
        ? ["size.mb", 2 ** 20]
        : ["size.gb", 2 ** 30];
  if (count < unit) return bytes;
  const digits = { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false };
  return t(id, { size: number(count / unit, digits), bytes });
}

/** Write the page's own words: `data-t` a text, `data-label` an aria-label, `data-placeholder` a placeholder. */
export function label(/** @type {Document} */ doc) {
  for (const el of doc.querySelectorAll("[data-t]"))
    el.textContent = t(/** @type {HTMLElement} */ (el).dataset.t ?? "");
  for (const el of doc.querySelectorAll("[data-label]"))
    el.setAttribute("aria-label", t(/** @type {HTMLElement} */ (el).dataset.label ?? ""));
  for (const el of doc.querySelectorAll("[data-placeholder]"))
    el.setAttribute("placeholder", t(/** @type {HTMLElement} */ (el).dataset.placeholder ?? ""));
}
