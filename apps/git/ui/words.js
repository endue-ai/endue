// What the person reads when something fails: a code and its values, worded where it is shown
// (`error.<id>` in the catalogs). The message stays English, for what an agent is answered.

/** @typedef {(id: string, params?: Record<string, string | number>) => string} Say */

export class Said extends Error {
  /**
   * @param {string | undefined} id The catalog id after `error.`; none for what git itself said.
   * @param {string} message
   * @param {Record<string, string | number>} [params]
   */
  constructor(id, message, params = {}) {
    super(message);
    this.name = "Said";
    this.id = id;
    this.params = params;
  }
}

/** An error in the person's language: its words when it has them, else what it said. */
export function describe(/** @type {unknown} */ error, /** @type {Say} */ t) {
  const { id, params } = /** @type {Partial<Said>} */ (error ?? {});
  if (typeof id === "string") return t(`error.${id}`, params);
  return error instanceof Error ? error.message : String(error);
}
