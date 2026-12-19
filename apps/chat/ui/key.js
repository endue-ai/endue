// The desk's own key for the endue account's connectors (ADR 0407) reads; sending, reacting,
// editing and marking read through the account's chat (endue.chat-accounts, ADR 0820) need it to
// publish, and deleting needs it to delete. The key is widened once, on something the person does,
// never on a conversation merely opened: marking read on open waits until the key may publish.
import { Said } from "./say.js";

/** The connector over the endue account's chat accounts. */
export const ENDUE_CHAT = "endue.chat-accounts";
const ACCOUNT = /** @type {const} */ ({ permission: "account:manage" });

/**
 * @param {{ call(method: string, params: unknown): Promise<any> }} bridge
 */
export function createKey(bridge) {
  return {
    /**
     * Whether `action` through `connector` may go: any other connector's always may; the
     * account's chat when the key may do it, widened first when `ask`.
     * @param {string} connector
     * @param {string} action
     * @param {boolean} ask
     */
    async ready(connector, action, ask) {
      if (connector !== ENDUE_CHAT) return true;
      const power = action === "delete" ? "delete" : "publish";
      const status = await bridge
        .call("account.connectors.status", { scope: ACCOUNT })
        .catch(() => null);
      if (status?.may?.includes(power)) return true;
      if (!ask) return false;
      const after = await bridge
        .call("account.connectors.enable", { scope: ACCOUNT, allow: [power] })
        .catch((/** @type {unknown} */ error) => ({
          may: [],
          problem: error instanceof Error ? error.message : String(error),
        }));
      if (after?.may?.includes(power)) return true;
      const why = String(after?.problem ?? "").replace(/\.$/, "");
      throw new Said(
        "keyRefused",
        { why },
        `The endue account's chat cannot be changed from this desk: ${why}.`,
      );
    },
  };
}
