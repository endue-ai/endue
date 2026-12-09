// Archives' words in the desk's language. main.js binds ctx.messages once; any module then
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

/** Sentences said one after another: a space between them, or what the language puts there. */
export class Joined {
  /** @param {Array<{ toString(): string, english: string }>} parts */
  constructor(parts) {
    this.parts = parts;
  }
  toString() {
    return this.parts.map(String).join(t("join"));
  }
  get english() {
    return this.parts.map((part) => part.english).join(" ");
  }
}

/**
 * A failure a person reads: `english` is what the desk, an agent or a log sees (the message), `id`
 * and `params` what the page words in the desk's language.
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

/**
 * What a person reads of a failure or a sentence: the words of a Coded or a Said, else the message.
 * @param {unknown} error
 */
export const text = (error) =>
  error instanceof Coded || error instanceof Said
    ? error
    : error instanceof Error
      ? error.message
      : String(error);

/**
 * A library's or parser's own English sentence worded in one of a few codes: the catalog's sentence
 * leads, and what the program said follows in English (what a program said stays as it said it).
 * @param {unknown} error an Error or a sentence
 * @param {string} [prefix] the catalog's family: `note.damaged`, `note.encrypted`, ...
 */
export function explain(error, prefix = "note") {
  const detail = (error instanceof Error ? error.message : String(error)).trim();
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
  return new Said(`${prefix}.${code}`, { detail });
}

/**
 * `explain`, as an Error a caller can throw: the program's English is its message.
 * @param {unknown} error
 */
export function explained(error) {
  const why = explain(error);
  return new Coded(String(why.params.detail), why.id, { detail: String(why.params.detail) });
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
 * and the program's English after it.
 * @param {unknown} error
 */
export function spoken(error) {
  if (error instanceof Coded) return error;
  const english = error instanceof Error ? error.message : String(error);
  const own = worded(english);
  return own instanceof Said ? own : explain(error);
}
