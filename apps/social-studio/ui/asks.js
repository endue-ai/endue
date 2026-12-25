// What the studio may do, asked for when it first needs it: the app's own permissions (the drafts'
// files, a picture the person picked, the account, the assistant) and what the key may do at endue
// (account.connectors.*). Each ask says why. What the person refused is thrown as it was refused, so
// that the page can say which permission is missing.
import { READ, WRITE } from "./drafts.js";

/** @typedef {"drafts" | "write" | "pictures" | "account" | "help"} Why */

const ACCOUNT = Object.freeze({ permission: "account:manage" });
export const codeOf = (/** @type {unknown} */ e) =>
  String(/** @type {{ code?: unknown }} */ (e)?.code ?? "");

/**
 * @param {Pick<import("@endue-ai/app-sdk").AppContext, "bridge">} ctx
 * @param {{ t(id: string, params?: Record<string, unknown>): string }} deps
 */
export function createAsks(ctx, deps) {
  /** `call`, and once more after asking the person for `scope` with the reason for `why`. */
  const granted = async (
    /** @type {() => Promise<any>} */ call,
    /** @type {Record<string, unknown>} */ scope,
    /** @type {Why} */ why,
  ) => {
    try {
      return await call();
    } catch (error) {
      if (codeOf(error) !== "permission_denied") throw error;
      const answer = await ctx.bridge
        .call(
          "perm.request",
          /** @type {never} */ ({ permission: scope, reason: deps.t(`grant.${why}`) }),
        )
        .catch(() => ({ granted: false }));
      if (!answer.granted) throw error;
      return call();
    }
  };
  /** The drafts' files through the bridge; a copied picture asks to read its source. */
  const fs = {
    call: (/** @type {string} */ method, /** @type {Record<string, any>} */ params) => {
      const call = () =>
        ctx.bridge.call(/** @type {never} */ (method), /** @type {never} */ (params));
      if (method === "fs.copy") return granted(call, params.fromScope, "pictures");
      return params.scope === READ ? granted(call, READ, "drafts") : granted(call, WRITE, "write");
    },
  };
  /** What the account says the key may do now. */
  const account = () =>
    granted(
      () => ctx.bridge.call("account.connectors.status", { scope: ACCOUNT }),
      ACCOUNT,
      "account",
    );

  /** The key may `power` (publish, delete), widened once with the person's click if not. */
  async function mayDo(/** @type {"publish" | "delete"} */ power) {
    const status = await account();
    if (status.may?.includes(power)) return;
    const after = await ctx.bridge.call("account.connectors.enable", {
      scope: ACCOUNT,
      allow: [power],
    });
    if (!after.may?.includes(power)) throw new Error(after.problem || deps.t("keyRefused"));
  }
  return { granted, fs, account, mayDo };
}
