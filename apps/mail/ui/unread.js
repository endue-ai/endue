// How many unread messages the inbox holds, as the navigation says it. The index is asked once; from
// then on the changes it reports keep the count, so a sync of many messages asks nothing more. Past a
// page of unread messages ("500+") the keys are not all known and a change asks again.
import { inMailbox, keyOf, MAILBOXES, mailboxOf } from "./model.js";

/**
 * @typedef {import("@endue-ai/bridge").ItemPage} ItemPage
 * @typedef {import("@endue-ai/bridge").ItemQuery} ItemQuery
 * @typedef {import("@endue-ai/bridge").MessageItem} MessageItem
 * @typedef {{
 *   state: import("./state.js").State,
 *   query(query: ItemQuery): Promise<ItemPage>,
 *   changed(): void,
 *   delayMs: number,
 * }} Deps
 * `changed` shows the navigation again.
 */

const MOST = 500;

/** @param {Deps} deps */
export function createUnread({ state, query, changed, delayMs }) {
  const inbox = mailboxOf("inbox") ?? MAILBOXES[0];
  /** The unread messages by key; null while they are not all known. @type {Set<string> | null} */
  let keys = null;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let later;

  const say = (/** @type {number} */ n, more = false) => {
    state.unread = n === 0 ? "" : more || n > MOST ? `${MOST}+` : String(n);
  };

  /** Ask the index. */
  const count = async () => {
    clearTimeout(later);
    keys = null;
    const account = state.account;
    try {
      const { items, cursor } = await query({
        kinds: ["message"],
        ...(account ? { sources: [account] } : {}),
        where: [{ field: "unread", op: "eq", value: true }, ...inbox.where],
        limit: MOST,
      });
      if (account !== state.account) return;
      keys = cursor ? null : new Set(items.map((item) => keyOf(item.source, item.id)));
      say(items.length, cursor !== undefined);
    } catch {
      state.unread = "";
    }
    changed();
  };

  return {
    count,

    /** Items changed, by key; null for one that left. @param {Map<string, MessageItem | null>} changes */
    take: (changes) => {
      if (!keys) {
        clearTimeout(later);
        later = setTimeout(() => void count(), delayMs);
        return;
      }
      const filter = { account: state.account ?? undefined };
      for (const [key, item] of changes) {
        if (item?.unread && inMailbox(item, inbox, filter)) keys.add(key);
        else keys.delete(key);
      }
      const before = state.unread;
      say(keys.size);
      if (state.unread !== before) changed();
    },
  };
}
