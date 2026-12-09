// What the page says in the person's language: a reason a file shows no pages, a format's name, a
// placeholder for a picture, a size, a number. Modules pass ids and values (model.js `Reason`,
// `Image.missing`); the words are made here, where they are shown.

/** @typedef {import("@endue-ai/app-sdk").AppMessages} Messages */

/** A reason's text: a value that names a noun (`noun.word`) is worded first. */
export function reasonText(
  /** @type {Messages["t"]} */ t,
  /** @type {import("./model.js").Reason} */ { id, params = {} },
) {
  const worded = Object.entries(params).map(([key, value]) => [
    key,
    typeof value === "string" && value.startsWith("noun.") ? t(value) : value,
  ]);
  return t(id, Object.fromEntries(worded));
}

/** The name of a format in the person's language; `fallback` (its English name) for one without. */
export function formatText(
  /** @type {Messages["t"]} */ t,
  /** @type {string} */ format,
  /** @type {string} */ fallback,
) {
  const id = `format.${format}`;
  const text = t(id);
  return text === id ? fallback : text;
}

/** What stands for a picture that cannot be shown: its name (or the document's), and why. */
export function missingText(
  /** @type {Messages["t"]} */ t,
  /** @type {{ alt: string, what: string, kind?: string }} */ { alt, what, kind },
) {
  const name = alt || t(`image.${what}`);
  if (kind === "linked") return t("image.linked", { name });
  return kind ? t("image.absentKind", { name, kind }) : t("image.absent", { name });
}

/** A count of bytes: whole bytes, then KB, then MB with a decimal. */
export function sizeText(/** @type {Messages} */ { t, language }, /** @type {number} */ bytes) {
  const number = (/** @type {number} */ value, digits = 0) =>
    new Intl.NumberFormat(language(), {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
  if (bytes < 1024) return t("size.bytes", { count: bytes, size: number(bytes) });
  if (bytes < 1024 * 1024) return `${number(Math.round(bytes / 1024))} KB`;
  return `${number(bytes / 1024 / 1024, 1)} MB`;
}

/**
 * An error the person reads: its message is English, for the desk and for agents; `said` is the
 * message id and values the status line words in the person's language.
 * @param {string} english
 * @param {string} id
 * @param {Record<string, string | number>} [params]
 */
export function saidError(english, id, params = {}) {
  return Object.assign(new Error(english), { said: { id, params } });
}

/** What the status line says of an error: its `said` in the person's language, else its message. */
export function errorText(/** @type {Messages["t"]} */ t, /** @type {unknown} */ error) {
  const said = /** @type {{ said?: { id: string, params: Record<string, string | number> } }} */ (
    error
  )?.said;
  if (said) return t(said.id, said.params);
  return error instanceof Error ? error.message : String(error);
}
