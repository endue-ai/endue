// What the page says in the person's language. Modules pass ids and values (open.js `Reason`,
// problem.js, `label`/`what` of a picture); the words are made here, where they are shown.
import { caught, worded } from "@endue-ai/ui";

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
 * An error the person reads: its message is English, for agents; `said` is the message id and values
 * the status line words in the person's language, and `cause` the error it was made of, which says why.
 * @param {string} english
 * @param {string} id
 * @param {Record<string, string | number>} [params]
 * @param {unknown} [cause]
 */
export function saidError(english, id, params = {}, cause = undefined) {
  const { message } = worded(english, cause, "en");
  return Object.assign(new Error(message, { cause }), { said: { id, params } });
}

/**
 * What the status line says of an error: its `said` in the person's language, over why. What the
 * person stopped is no failure.
 * @param {Messages["t"]} t @param {unknown} error @returns {import("@endue-ai/ui").Status}
 */
export function errorSaid(t, error) {
  const { said, cause } =
    /** @type {{ said?: { id: string, params: Record<string, string | number> }, cause?: unknown }} */ (
      error ?? {}
    );
  if (!said) return caught(error);
  const title = t(said.id, said.params);
  if (said.id === "error.cancelled") return title;
  return cause === undefined ? { text: title } : caught(cause, title);
}
