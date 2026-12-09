// What a reader found wrong in a file, as a message id with its values: the details view words it in
// the person's language (`detail.<id>` of the catalog). Its `message` is the id, for logs.

export class Problem extends Error {
  /**
   * @param {string} id
   * @param {Record<string, string | number>} [params]
   */
  constructor(id, params) {
    super(id);
    this.name = "Problem";
    /** @type {import("./open.js").Reason} */
    this.detail = params ? { id: `detail.${id}`, params } : { id: `detail.${id}` };
  }
}
