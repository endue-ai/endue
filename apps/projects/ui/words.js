// The app's words: ctx.messages, held here so that the model, the layouts and the renderers read the
// desk's language without passing it down. `bind` runs once, when the app starts.
import { caught, worded } from "@endue-ai/ui";

/**
 * @typedef {{
 *   t(id: string, params?: Record<string, string | number>): string, language(): string,
 * }} Messages
 */

/** @type {Messages} */
let messages = { t: (id) => id, language: () => "en" };

export const bind = (/** @type {Messages} */ ctx) => {
  messages = ctx;
};

/** A message of the catalog, in the desk's language. */
export const t = (
  /** @type {string} */ id,
  /** @type {Record<string, string | number>} */ params,
) => messages.t(id, params);
export const lang = () => messages.language();

/** A number as the language writes it, without thousands separators. */
export const num = (/** @type {number} */ value) =>
  new Intl.NumberFormat(lang(), { useGrouping: false, maximumFractionDigits: 2 }).format(value);

/** Names sorted and compared as the language does. */
export const byName = (/** @type {string} */ a, /** @type {string} */ b) =>
  a.localeCompare(b, lang(), { sensitivity: "base" });

/** Names as a sentence lists them: "GitHub", "GitHub or Jira", "Asana, GitHub or Jira". */
export function anyOf(/** @type {string[]} */ names) {
  const [first = "", ...rest] = names.slice(0, -1);
  const head = rest.reduce((a, b) => t("list.more", { a, b }), first);
  return names.length < 2
    ? first || (names[0] ?? "")
    : t("list.or", { head, last: names.at(-1) ?? "" });
}

/** An error whose message is a sentence of the catalog, then why when another one caused it. */
export const failure = (
  /** @type {string} */ id,
  /** @type {Record<string, string | number>} */ params = {},
  /** @type {unknown} */ cause = undefined,
) => worded(t(id, params), cause, lang());

/**
 * What the status line shows of an error: what the desk or a connector refused is a failure, what the
 * app itself does not do a note.
 * @param {unknown} error
 * @returns {import("@endue-ai/ui").ErrorPanel}
 */
export function statusOf(error) {
  const panel = caught(error);
  return panel.text === undefined ? panel : { ...panel, tone: "warning" };
}
