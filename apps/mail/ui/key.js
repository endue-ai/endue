// The desk's own key for the endue account's connectors (ADR 0407) reads; sending, moving and
// marking through the account's mail (endue.mail-accounts, ADR 0819) need it to publish. The key
// is widened once, on something the person does (a send, a move, a mark), never on a message
// merely opened: marking read on open waits until the key may publish.
import { Failure } from "./words.js";

/** The connector over the endue account's mail accounts. */
export const ENDUE_MAIL = "endue.mail-accounts";
const ACCOUNT = /** @type {const} */ ({ permission: "account:manage" });

/**
 * @param {{ call(method: string, params: unknown): Promise<any> }} bridge
 */
export function createKey(bridge) {
  return {
    /**
     * Whether an action through `connector` may go: any other connector's always may; the
     * account's mail when the key may publish, widened first when `ask`.
     * @param {string} connector
     * @param {boolean} ask
     */
    async ready(connector, ask) {
      if (connector !== ENDUE_MAIL) return true;
      const status = await bridge
        .call("account.connectors.status", { scope: ACCOUNT })
        .catch(() => null);
      if (status?.may?.includes("publish")) return true;
      if (!ask) return false;
      const after = await bridge
        .call("account.connectors.enable", { scope: ACCOUNT, allow: ["publish"] })
        .catch((/** @type {unknown} */ error) => ({
          may: [],
          problem: error instanceof Error ? error.message : String(error),
        }));
      if (after?.may?.includes("publish")) return true;
      const why = String(after?.problem ?? "").replace(/\.$/, "");
      throw new Failure(
        "keyRefused",
        { why },
        `The endue account's mail cannot be changed from this desk: ${why}.`,
      );
    },
  };
}
