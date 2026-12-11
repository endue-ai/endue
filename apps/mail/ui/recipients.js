// Recipients from the person's contacts (ED-11, ADR 0482): once the person lets Mail read the
// `person` items of `desk.contacts`, To, Cc and Bcc suggest `Name <address>` from them through one
// datalist. Without that grant, or with no contacts connected, nothing is suggested and nothing is
// said: Mail works as before.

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
    name && name !== email ? `${name} <${email}>` : email,
  );
}

/**
 * Offer `list` under To, Cc and Bcc of the composer `root`; an empty list offers nothing.
 * @param {Document} doc
 * @param {HTMLElement} root
 * @param {string[]} list
 */
export function offerRecipients(doc, root, list) {
  const id = "mail-recipients";
  doc.getElementById(id)?.remove();
  const inputs = ["to", "cc", "bcc"].map((name) => root.querySelector(`[name=${name}]`));
  if (list.length === 0) {
    for (const input of inputs) input?.removeAttribute("list");
    return;
  }
  const datalist = doc.createElement("datalist");
  datalist.id = id;
  for (const value of list) {
    const option = doc.createElement("option");
    option.value = value;
    datalist.append(option);
  }
  root.append(datalist);
  for (const input of inputs) input?.setAttribute("list", id);
}
