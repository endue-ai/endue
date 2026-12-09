// Image Studio's words in the desk's language. main.js binds ctx.messages once; any module then draws with
// t() where it shows a text. Nothing here keeps a text, only the lookup.
//
// `Said` and `Coded` are worded when read, so they follow a change of language. A worker cannot send
// either (a class instance does not survive the copy to the page): it sends a code and parameters,
// and the page makes the `Coded` (client.js).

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
 * A sentence worded when it is read, so it follows the desk's language.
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
  /** @override */
  toString() {
    return t(this.id, this.params);
  }
}

/** What to show of a failure: the words of a coded one, else its English message. */
export const text = (/** @type {unknown} */ error) =>
  error instanceof Coded ? error : error instanceof Error ? error.message : String(error);

/**
 * What the engine (a Rust program in WebAssembly) says when it refuses a request, by its sentence:
 * each is worded here, so a person reads it in her language; a sentence not in the table is shown
 * as the engine said it, in English.
 */
const ENGINE = /** @type {Record<string, string>} */ ({
  "RGBA data does not match the image dimensions.": "engine.rgbaMismatch",
  "Use an image up to 16 megapixels and 16,384 pixels on each side.": "error.imageTooBig",
  "Use a blur radius from 1 to 32 pixels.": "engine.blurRadius",
  "Use adjustment values between -100 and 100.": "engine.adjustRange",
  "Use a sharpen amount from 1 to 100.": "engine.sharpenAmount",
  "The crop must fit inside the current image.": "engine.cropFit",
  "Choose a rotation of 90, 180 or 270 degrees.": "engine.rotation",
  "This layer stack exceeds 192 MiB. Resize the canvas or remove a layer.": "engine.stackTooBig",
  "Use a layer opacity from 0 to 100 percent.": "engine.opacity",
  "The layer position is outside the stack.": "engine.layerPosition",
  "Keep at least one layer in the image.": "engine.lastLayer",
  "That layer is no longer in the image.": "engine.layerGone",
  "An image can have up to eight layers.": "engine.layerLimit",
  "Use a layer name of 1 to 80 visible characters.": "engine.layerName",
  "Open an image first.": "error.openFirst",
  "The edit request is too large.": "engine.requestLarge",
  "Apply one to sixteen operations in a batch.": "error.batch",
  "There are no later edits to redo.": "engine.noRedo",
  "The draft's edit history is invalid.": "engine.badHistory",
  "There are no earlier edits to undo.": "engine.noUndo",
  "Use a radius from 1 to 256 pixels and a strength from 1 to 100 percent.": "engine.brush",
  "Choose an RGB brush color.": "engine.brushColor",
  "Use 1 to 128 brush points inside the canvas.": "engine.brushPoints",
});

/**
 * A failure that came back from a worker as a sentence and perhaps a code: a code makes it a
 * `Coded` (the page words it), a sentence the engine said that the table knows does too.
 * @param {string} message @param {string} [id] @param {Record<string, string | number>} [params]
 */
export function fromWorker(message, id = undefined, params = undefined) {
  const known = id ?? ENGINE[message];
  return known ? new Coded(message, known, params) : new Error(message);
}
