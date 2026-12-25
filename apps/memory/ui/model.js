// What the memory inspector shows, without a DOM: rows from memory entries (specs/memory/v0), the
// kinds to filter by, and the words for when and by whom. Pure functions, unit tested on their own.

/** @typedef {import("@endue-ai/bridge").MemoryEntry} Entry */
/** @typedef {"all" | "fact" | "episode"} Filter */

/**
 * @typedef {object} Row
 * @property {string} id
 * @property {"fact" | "episode"} kind
 * @property {string} text      the fact, or what was asked
 * @property {string} [answer]  what Eris answered, for an episode
 * @property {string} meta      who and when, for people
 * @property {string[]} tags
 * @property {string} [snippet] the words a search matched
 * @property {boolean} long     too long to show whole in the list: a few lines until asked for all
 */

export const FILTERS = /** @type {const} */ (["all", "fact", "episode"]);

/** The messages that name each kind. */
export const LABELS = {
  all: "filter.all",
  fact: "filter.fact",
  episode: "filter.episode",
};

/** This app's id: what the person keeps or edits in this page is written by it. */
export const SELF = "endue.memory";

/** Who a turn is kept by when the desk did what its line asked for by itself, with no model. */
const DESK = "desk";

/** More characters than this (asked and answered together) and a row shows a few lines of them. */
export const LONG = 200;

/**
 * The words in the desk's language: `t` is ctx.messages.t, `language` its language.
 * @typedef {{ t(id: string, params?: Record<string, string | number>): string, language(): string }} Words
 */

/** Who wrote an entry, for people: another app by the last word of its id, never the id. @param {string} by @param {Words} words */
export function keptBy(by, { t }) {
  if (by === "person" || by === SELF) return t("meta.you");
  if (by === "eris") return t("meta.eris");
  if (by.startsWith("agent:")) return t("meta.agent", { name: by.slice("agent:".length) });
  const word = by
    .slice(by.lastIndexOf(".") + 1)
    .replace(/[-_]+/g, " ")
    .trim();
  return word
    ? t("meta.app", { name: `${word[0]?.toUpperCase()}${word.slice(1)}` })
    : t("meta.other", { name: by });
}

/** A date for people, in the local time zone and the desk's language. @param {string} at @param {Words} words */
export function when(at, { language }) {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return at;
  // English keeps its day-first dates.
  return date.toLocaleString(language() === "en" ? "en-GB" : language(), {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * One row per entry, in the order given; `snippets` by id come from a search.
 * @param {Entry[]} entries
 * @param {Words} words
 * @param {Map<string, string>} [snippets]
 * @returns {Row[]}
 */
export function rows(entries, words, snippets = new Map()) {
  const { t } = words;
  return entries.map((entry) => {
    const snippet = snippets.get(entry.id);
    if (entry.kind === "fact") {
      const kept = keptBy(entry.by, words);
      const at = when(entry.at, words);
      return {
        id: entry.id,
        kind: "fact",
        text: entry.text,
        meta: entry.updated
          ? t("meta.factEdited", { kept, when: at, edited: when(entry.updated, words) })
          : t("meta.fact", { kept, when: at }),
        tags: entry.tags ?? [],
        long: entry.text.length > LONG,
        ...(snippet ? { snippet } : {}),
      };
    }
    const count = entry.steps?.length ?? 0;
    const at = when(entry.at, words);
    const did = count ? t("meta.episode", { when: at, count }) : at;
    return {
      id: entry.id,
      kind: "episode",
      text: entry.asked,
      answer: entry.answered,
      meta: entry.by === DESK ? t("meta.act", { when: at }) : did,
      tags: [],
      long: entry.asked.length + entry.answered.length > LONG,
      ...(snippet ? { snippet } : {}),
    };
  });
}

/** What the list says when it is empty. @param {Filter} filter @param {string} query @param {Words} words */
export function emptyText(filter, query, { t }) {
  if (query) return t("empty.search", { query });
  return t(`empty.${filter}`);
}

/**
 * The question before forgetting everything of `filter`. `count` entries are shown; it is said only
 * when it is all of them (no search, no page cut short).
 * @param {{ filter: Filter, count: number, more: boolean, query: string }} shown
 * @param {Words} words
 * @returns {import("@endue-ai/ui").ConfirmOptions}
 */
export function forgetAllQuestion({ filter, count, more, query }, { t }) {
  const known = !query && !more && count > 0;
  const sentence = known ? t(`ask.${filter}.known`, { count }) : t(`ask.${filter}.unknown`);
  const body = query
    ? t("ask.textNote", { sentence, note: t("ask.note", { query }) })
    : t("ask.text", { sentence });
  const action =
    known && filter !== "all" ? t(`ask.${filter}.yesCount`, { count }) : t(`ask.${filter}.yes`);
  return { title: t(`ask.${filter}.title`), body, action, danger: true };
}

/** What the status line says once everything of `filter` is forgotten. @param {Filter} filter @param {number} n @param {Words} words */
export function forgotText(filter, n, { t }) {
  return n === 0 ? t("forgot.none") : t(`forgot.${filter}`, { count: n });
}
