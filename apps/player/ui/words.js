// The player's words in the desk's language. main.js binds ctx.messages once; any module then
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
    el.textContent = t(/** @type {HTMLElement} */ (el).dataset.t ?? "");
  for (const [name, attribute] of Object.entries(FILLS))
    for (const el of root.querySelectorAll(`[data-${name}]`))
      el.setAttribute(attribute, t(/** @type {HTMLElement} */ (el).dataset[name] ?? ""));
}

/** A number in the desk's language. */
export const number = (
  /** @type {number} */ value,
  /** @type {Intl.NumberFormatOptions | undefined} */ options = undefined,
) => new Intl.NumberFormat(language(), options).format(value);

/**
 * A sentence worded when it is read, so it follows the desk's language: `id` and `params` are what
 * the catalog words. `String(said)` is the text in the language of the moment.
 */
export class Said {
  /**
   * @param {string} id
   * @param {Record<string, string | number | string[]>} [params] a list is worded when it is read
   * @param {"and" | "or"} [last] how a list of the params ends
   */
  constructor(id, params = {}, last = "and") {
    this.id = id;
    this.params = params;
    this.last = last;
  }
  toString() {
    /** @type {Record<string, string | number>} */
    const plain = {};
    for (const [key, value] of Object.entries(this.params))
      plain[key] = Array.isArray(value) ? list(value, this.last) : value;
    return t(this.id, plain);
  }
}

/**
 * A failure a person reads: `english` is what an agent or a log sees (the message), `id` and `params`
 * what the page words in the desk's language, and `cause` the error it was made of, which says why.
 */
export class Coded extends Error {
  /** @param {string} english @param {string} id @param {Record<string, string | number>} [params] @param {unknown} [cause] */
  constructor(english, id, params = {}, cause = undefined) {
    super(worded(english, cause, "en").message, { cause });
    this.name = "Coded";
    this.id = id;
    this.params = params;
  }
  toString() {
    return t(this.id, this.params);
  }
}

/** Where the person's own doing ended, not a failure: the status line says it as a sentence. */
const REMARKS = new Set([
  "error.firstEntry",
  "error.lastEntry",
  "error.opening",
  "error.subtitleChanged",
]);
/** Sentences about the playback that say what failed, or what plays only in part. */
const TROUBLE = /** @type {Record<string, "danger" | "warning">} */ ({
  "say.stalled": "danger",
  "say.dropping": "warning",
  "say.noSound": "warning",
});

/**
 * What the status line shows: a sentence as it is, a failure as the panel that says why.
 * @param {unknown} words @returns {import("@endue-ai/ui").Status}
 */
export function statusOf(words) {
  const said = String(words);
  if (words instanceof Said && TROUBLE[words.id]) return { text: said, tone: TROUBLE[words.id] };
  if (!(words instanceof Error)) return said;
  if (!(words instanceof Coded)) return caught(words);
  if (REMARKS.has(words.id)) return said;
  return words.cause === undefined ? { text: said } : caught(words.cause, said);
}

/**
 * A program's own English sentence (a reader, the remuxer, a decoder) worded in one of a few codes:
 * the catalog's sentence leads, and what the program said follows in English.
 * @param {unknown} error an Error or a sentence
 */
export function explain(error) {
  const detail = (error instanceof Error ? error.message : String(error)).trim();
  /** @type {[RegExp, string][]} */
  const codes = [
    [/encrypted|protected|\bDRM\b/i, "encrypted"],
    [/match no audio or video format|is not a file the player knows/i, "unknown"],
    [
      /cannot remux|cannot play|not played|not one the player|not a form|no codec|no stream the player|no program the player|decoders? (?:cannot|could not)|no .*decoder|XML parser|Web Audio|Media Source|cannot run/i,
      "unsupported",
    ],
  ];
  const code = codes.find(([pattern]) => pattern.test(detail))?.[1] ?? "damaged";
  return new Said(`why.${code}`, { detail });
}

/** A list in words ("A, B and C"), in the desk's language. */
export function list(/** @type {string[]} */ items, last = "and") {
  if (items.length < 2) return items[0] ?? "";
  if (language().startsWith("en"))
    return `${items.slice(0, -1).join(", ")} ${last} ${items.at(-1)}`;
  return new Intl.ListFormat(language(), {
    type: last === "or" ? "disjunction" : "conjunction",
  }).format(items);
}

const GENERIC = /** @type {Record<string, string>} */ ({
  Unknown: "format.unknown",
  Subtitles: "format.subtitles",
  Playlist: "format.playlist",
  "CUE sheet": "format.cue",
});

/** A format's name as a person reads it: the generic ones are the catalog's, the rest are names. */
export function formatName(/** @type {string} */ format) {
  const id = GENERIC[format];
  if (id) return t(id);
  const playlist = /^(M3U|PLS|XSPF) playlist$/.exec(format);
  return playlist ? t("format.kind", { kind: playlist[1] ?? "" }) : format;
}

/**
 * `explain`, as an Error a caller can throw: the program's English is its message.
 * @param {unknown} error
 */
export function explained(error) {
  const why = explain(error);
  return new Coded(String(why.params.detail), why.id, { detail: String(why.params.detail) });
}
