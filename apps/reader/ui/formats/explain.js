// What the libraries of endue.formats and the decoders say when a file does not open is an English
// sentence of the parser's. The person reads one of four words for it (why.damaged, why.encrypted,
// why.unsupported, why.decoder); the sentence itself follows as what a program said.

const ENCRYPTED = /encrypt|password|protected|locked/i;
const STOPPED = /decoder (stopped|worker could not)|could not be loaded/i;
const UNSUPPORTED =
  /not (read|supported|decoded|extracted|handled|implemented)|unsupported|does not read|cannot read|unknown (method|compression|version|codec|format)|more memory than/i;

/**
 * @param {unknown} error An error, or the sentence of one.
 * @returns {{ code: "encrypted" | "unsupported" | "decoder" | "damaged", detail: string }}
 */
export function explain(error) {
  const detail = (error instanceof Error ? error.message : String(error)).trim();
  if (STOPPED.test(detail)) return { code: "decoder", detail };
  if (ENCRYPTED.test(detail)) return { code: "encrypted", detail };
  return { code: UNSUPPORTED.test(detail) ? "unsupported" : "damaged", detail };
}

/** The `more` of an Unreadable for what a library said: its words by code, its sentence as a fact. */
export const unreadable = (/** @type {unknown} */ error, /** @type {string} */ format) => {
  const { code, detail } = explain(error);
  return { format, code, facts: detail ? [{ label: "Problem", value: detail.slice(0, 200) }] : [] };
};
