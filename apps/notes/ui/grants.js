// Notes' file calls under its grants: notes ask for, and work under, whole folders, but for a file the
// person chose in a dialog, which is granted alone (dialog.open, dialog.save) and called under a scope
// of that file. A call the grants do not cover asks once for the file's folder (perm.request) and tries
// again; every failure is an Error whose message says what happened and why. A quiet read never asks.
import { worded } from "@endue-ai/ui";
import { folderOf } from "./paths.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("@endue-ai/bridge").Permission} Permission
 * @typedef {"fs:read" | "fs:write"} FsPermission
 */

/**
 * The scope an fs call carries, as the manifest's permissions write it.
 * @template {FsPermission} P
 * @typedef {{ permission: P, paths: string[] }} FsScope
 */

/**
 * @template {FsPermission} P
 * @param {P} permission
 * @param {string} path
 * @returns {FsScope<P>}
 */
export const scopeOf = (permission, path) => {
  const folder = folderOf(path);
  return { permission, paths: [`${folder}/**`] };
};

/**
 * The scope of a file alone, or of its folder where its name would read as a pattern.
 * @template {FsPermission} P
 * @param {P} permission
 * @param {string} path
 * @returns {FsScope<P>}
 */
export const aloneOf = (permission, path) =>
  /[*?]/u.test(path) ? scopeOf(permission, path) : { permission, paths: [path] };

export const codeOf = (/** @type {unknown} */ error) =>
  /** @type {{ code?: string }} */ (error)?.code ?? "error";

/**
 * @param {AppContext["bridge"]} bridge
 * @param {(id: string, params?: Record<string, string | number>) => string} t the words of an error
 */
export function createGrants(bridge, t) {
  /** Files a dialog granted, with what it granted. @type {Map<string, Set<FsPermission>>} */
  const chosen = new Map();
  /**
   * A dialog granted `permission` on `path` alone.
   * @param {FsPermission} permission
   * @param {string} path
   */
  const chose = (permission, path) => {
    const held = chosen.get(path) ?? new Set();
    held.add(permission);
    chosen.set(path, held);
  };
  /**
   * The scope a call on `path` carries: the file alone when a dialog granted it, else its folder.
   * @template {FsPermission} P
   * @param {P} permission
   * @param {string} path
   * @returns {FsScope<P>}
   */
  const scopeFor = (permission, path) =>
    chosen.get(path)?.has(permission) ? { permission, paths: [path] } : scopeOf(permission, path);

  /**
   * One fs call, asking once for the folder when the grants do not cover the file.
   * @template T
   * @template {FsPermission} P
   * @param {P} permission
   * @param {string} path
   * @param {(scope: FsScope<P>) => Promise<T>} call
   * @param {string} [why] the ask's reason, when it is not opening or saving the file
   * @param {{ ask?: boolean, exact?: boolean }} [options]
   * @returns {Promise<T>}
   */
  const withGrant = async (permission, path, call, why, { ask = true, exact = false } = {}) => {
    const verb = permission === "fs:read" ? "read" : "write";
    const scope = exact ? aloneOf(permission, path) : scopeFor(permission, path);
    const failed = (/** @type {unknown} */ error) =>
      worded(t(`error.${verb}Failed`, { path }), error);
    /** @type {Error} */
    let refused;
    try {
      return await call(scope);
    } catch (error) {
      refused = failed(error);
      if (!ask || codeOf(error) !== "permission_denied") throw refused;
    }
    const reason = why ?? t(verb === "read" ? "perm.open" : "perm.save", { path });
    // perm.request answers a refusal as a result; a failed ask counts as one.
    const decision = await bridge
      .call("perm.request", { permission: /** @type {Permission} */ (scope), reason })
      .catch(() => ({ granted: false }));
    if (!decision.granted) throw refused;
    try {
      return await call(scope);
    } catch (error) {
      throw failed(error);
    }
  };

  /** A file's text, asking for its folder when the grants do not cover it. */
  const read = async (/** @type {string} */ path) => {
    const { content } = await withGrant("fs:read", path, (scope) =>
      bridge.call("fs.read", { path, encoding: "utf8", scope }),
    );
    return content;
  };

  /** A file's text without asking (a note coming back from a sleep), or undefined. */
  const quietly = (/** @type {string} */ path) =>
    bridge.call("fs.read", { path, encoding: "utf8", scope: scopeFor("fs:read", path) }).then(
      ({ content }) => content,
      () => undefined,
    );

  /** @param {string} path @param {string} content @param {{ ask: boolean, exact: boolean }} options */
  const write = (path, content, options) =>
    withGrant(
      "fs:write",
      path,
      (scope) => bridge.call("fs.write", { path, content, encoding: "utf8", scope }),
      undefined,
      options,
    );

  return { withGrant, read, write, quietly, chose, scopeFor };
}
