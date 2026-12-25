// Archives' words in the desk's language. main.js binds ctx.messages once; any module then
// draws with t() where it shows a text. Nothing here keeps a text, only the lookup.
import { caught, worded as thrown } from "@endue-ai/ui";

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
   * @param {Record<string, string | number>} [params]
   * @param {string} [english] the sentence for an agent or a log, which stay English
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
 * How a long work ended, its sentences said one after another: a space between them, or what the
 * language puts there. `failure` is what ended it early, said first; `partial` when something the
 * person asked for was left out.
 */
export class Joined {
  /**
   * @param {Array<{ toString(): string, english: string }>} parts
   * @param {{ failure?: Coded, partial?: boolean }} [how]
   */
  constructor(parts, { failure, partial = false } = {}) {
    this.parts = parts;
    this.failure = failure;
    this.partial = partial;
  }
  /** The sentences after the failure's own. */
  get rest() {
    return this.parts.map(String).join(t("join"));
  }
  toString() {
    return this.failure ? `${this.failure}${t("join")}${this.rest}` : this.rest;
  }
  get english() {
    const said = this.parts.map((part) => part.english);
    return (this.failure ? [this.failure.message, ...said] : said).join(" ");
  }
}

/**
 * A failure a person reads: `english` is what an agent or a log sees (the message), `id` and `params`
 * what the page words in the desk's language, and `cause` the error it was made of, which says why.
 */
export class Coded extends Error {
  /** @param {string} english @param {string} id @param {Record<string, string | number>} [params] @param {unknown} [cause] */
  constructor(english, id, params = {}, cause = undefined) {
    super(thrown(english, cause, "en").message, { cause });
    this.name = "Coded";
    this.id = id;
    this.params = params;
    /** What a library or a parser said, in its own English: behind Details. @type {string | undefined} */
    this.details = undefined;
  }
  toString() {
    return t(this.id, this.params);
  }
}

/** What Archives does not do, or did not to all of it: a limit, not a failure. */
const LIMIT = /^(sentence\.|say\.(tooLarge|notOpened)$)/;

/**
 * What the status line, the note of a file with no list and the preview say: a sentence as it is, a
 * failure or a limit as the panel that says why.
 * @param {unknown} words @returns {string | import("@endue-ai/ui").ErrorPanel}
 */
export function statusOf(words) {
  if (words instanceof Joined) return ending(words);
  const said = String(words);
  if (words instanceof Said || words instanceof Coded) {
    if (LIMIT.test(words.id)) return { text: said, tone: "warning" };
    if (words.id === "say.once") return { text: said, tone: "attention" };
  }
  if (!(words instanceof Error)) return said;
  if (!(words instanceof Coded)) return caught(words);
  if (words.details) return { text: said, details: words.details };
  return words.cause === undefined ? { text: said } : caught(words.cause, said);
}

/** @param {Joined} words @returns {string | import("@endue-ai/ui").ErrorPanel} */
function ending(words) {
  if (!words.failure) return words.partial ? { text: words.rest, tone: "warning" } : words.rest;
  const why = statusOf(words.failure);
  return { ...(typeof why === "string" ? { text: why } : why), also: words.rest };
}

/**
 * `statusOf`, for a place that says only why something is not there: a reader's own sentence is a
 * limit there too.
 * @param {string | Said | Coded} words
 */
export const noteOf = (words) =>
  typeof words === "string"
    ? /** @type {const} */ ({ text: words, tone: "warning" })
    : statusOf(words);

/**
 * A library's or parser's own English sentence worded in one of a few codes: the catalog's sentence
 * is what the person reads, and what the program said stays as it said it, as the details.
 * @param {string} detail
 */
function explain(detail) {
  const stopped = /decoder (stopped|worker could not)|library worker|could not be loaded/i;
  const locked = /encrypt|password|protected|locked/i;
  const refused =
    /not (read|supported|decoded|extracted|handled|implemented|available)|unsupported|does not read|cannot read|unknown (method|compression|version|codec|format)|more memory than/i;
  const code = stopped.test(detail)
    ? "decoder"
    : locked.test(detail)
      ? "encrypted"
      : refused.test(detail)
        ? "unsupported"
        : "damaged";
  return Object.assign(new Coded(detail, `note.${code}`), { details: detail });
}

/** Sentences of Archives' own readers, by what each says; the id words it, `of` its parameters. */
const KNOWN =
  /** @type {Array<[RegExp, string, ((m: RegExpExecArray) => Record<string, string>)?]>} */ ([
    [/^Encrypted: not extracted\.$/, "sentence.encrypted"],
    [/^Extracting MSI streams is not available\.$/, "sentence.noMsi"],
    [
      /^(.+) decompression is not available\.$/,
      "sentence.noMethod",
      (m) => ({ method: m[1] ?? "" }),
    ],
    [
      /^This is not an archive, package or disk image that Archives reads\.$/,
      "sentence.notArchive",
    ],
    [/^This file continues in another cabinet, which is not read\.$/, "sentence.cabinet"],
    [/^Sparse tar entries are not read\.$/, "sentence.sparse"],
    [/^Devices and pipes hold no data\.$/, "sentence.devices"],
    [/^Data encoded as (.+) is not read\.$/, "sentence.encoded", (m) => ({ style: m[1] ?? "" })],
    [/^A torrent lists files; it does not hold them\.$/, "sentence.torrent"],
  ]);

/**
 * An English sentence of Archives' own readers as a Said, or the sentence itself when the program
 * that said it is not Archives.
 * @param {string | undefined} english
 */
export function worded(english) {
  if (english === undefined) return undefined;
  for (const [pattern, id, params] of KNOWN) {
    const found = pattern.exec(english);
    if (found) return new Said(id, params?.(found) ?? {});
  }
  return english;
}

/**
 * What a person reads of a failure a reader or a library threw: Archives' own sentence, else a code
 * over the program's English.
 * @param {unknown} error
 */
export function spoken(error) {
  if (error instanceof Coded) return error;
  const english = (error instanceof Error ? error.message : String(error)).trim();
  const own = worded(english);
  return own instanceof Said ? new Coded(english, own.id, own.params) : explain(english);
}
