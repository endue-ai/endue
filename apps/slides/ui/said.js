// What the page says in the person's language. Modules pass ids and values (open.js `Reason`,
// problem.js, `label`/`what` of a picture); the words are made here, where they are shown.

/** @typedef {import("@endue-ai/app-sdk").AppMessages} Messages */

/** A reason's text, with the problem found worded inside it. */
export function reasonText(
  /** @type {Messages["t"]} */ t,
  /** @type {import("./open.js").Reason} */ { id, params = {}, detail },
) {
  return t(id, detail ? { ...params, detail: reasonText(t, detail) } : params);
}

/** What stands for a picture or object that cannot be drawn: the file's own label, else the kind. */
export function placeholderText(
  /** @type {Messages["t"]} */ t,
  /** @type {{ label: string, what: string }} */ { label, what },
) {
  return label || t(`shape.${what}`);
}

/** A size in words: 512 bytes, 1.2 KB (1234 bytes). */
export function sizeText(/** @type {Messages} */ { t, language }, /** @type {number} */ n) {
  const number = (/** @type {number} */ value, digits = 0) =>
    new Intl.NumberFormat(language(), {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
  if (n < 1024) return t("size.bytes", { count: n, size: number(n) });
  const units = ["KB", "MB", "GB"];
  let value = n / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return t("size.long", {
    size: number(value, 1),
    unit: units[unit] ?? "",
    count: n,
    bytes: number(n),
  });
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
