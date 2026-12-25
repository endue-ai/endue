// Recipients from the person's contacts (ED-11, ADR 0482): once the person lets Mail read the
// `person` items of `desk.contacts`, To, Cc and Bcc suggest `Name <address>` from them, one recipient
// after another. Without that grant, or with no contacts connected, nothing is suggested and nothing
// is said: Mail works as before.
import { combobox } from "@endue-ai/ui";
import { formatAddress } from "./compose.js";

/** The scope of the read: person items of the desk's contacts, nothing else. */
export const PEOPLE = /** @type {const} */ ({
  permission: "data:read",
  kinds: ["person"],
  sources: ["desk.contacts"],
});
/** At most this many suggestions, so a large book stays a short list to scroll. */
const MOST = 2000;

/**
 * Every `Name <address>` the contacts hold, by name; empty when the read is refused or fails.
 * @param {{ call(method: string, params: unknown): Promise<unknown> }} bridge
 * @returns {Promise<string[]>}
 */
export async function recipients(bridge) {
  /** @type {string[]} */
  const found = [];
  /** @type {string | undefined} */
  let cursor;
  try {
    do {
      const query = { kinds: ["person"], sources: ["desk.contacts"], limit: 500, cursor };
      const page = /** @type {{ items?: Item[], cursor?: string }} */ (
        await bridge.call("data.query", { query, scope: PEOPLE })
      );
      for (const item of page.items ?? []) found.push(...addresses(item));
      cursor = page.cursor;
    } while (cursor && found.length < MOST);
  } catch {
    return [];
  }
  return [...new Set(found)].sort((a, b) => a.localeCompare(b)).slice(0, MOST);
}

/** @typedef {{ title?: string, emails?: string[] }} Item */

/** @param {Item} item */
function addresses(item) {
  const name = (item.title ?? "").replace(/[<>"]/gu, "").trim();
  return (item.emails ?? []).map((email) =>
    formatAddress(name === email ? { email } : { name, email }),
  );
}

/**
 * Offer `list` under To, Cc and Bcc of the composer `root`; an empty list leaves plain fields.
 * @param {HTMLElement} root
 * @param {string[]} list
 */
export function offerRecipients(root, list) {
  if (list.length === 0) return;
  const options = list.map((value) => ({ value }));
  for (const name of ["to", "cc", "bcc"]) {
    const input = /** @type {HTMLInputElement} */ (root.querySelector(`[name=${name}]`));
    combobox(input, { options, separator: "," });
  }
}
