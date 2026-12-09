// What Web itself says of a file, apart from the file's own text: the id and values of a message,
// which the page words in the desk's language (words.js), and its English, which an agent reads. The
// readers answer and throw it, in the worker too, which has no catalog.

/** @typedef {Record<string, string | number>} Params */
/** @typedef {{ id: string, english: string, params: Params }} Said */

/** @param {string} id @param {string} english @param {Params} [params] @returns {Said} */
export const said = (id, english, params = {}) => ({ id, english, params });

/** An error that says so. */
export class Problem extends Error {
  /** @param {string} id @param {string} english @param {Params} [params] */
  constructor(id, english, params) {
    super(english);
    this.said = said(id, english, params);
  }
}
