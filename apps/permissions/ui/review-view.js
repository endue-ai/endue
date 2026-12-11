// The list a review draws under the approval card (ADR 0542): every other waiting approval of the
// same command and scope, each a button that opens its own card, and the card's Approve all.

/**
 * @param {HTMLElement} card the approval card
 * @param {import("./approval.js").SameItem[]} same
 * @param {import("./words.js").Say} t
 * @param {(id: string) => void} open
 */
export function drawSame(card, same, t, open) {
  const box = /** @type {HTMLElement} */ (card.querySelector("#approval-same"));
  const all = /** @type {HTMLElement} */ (card.querySelector("[data-answer=list]"));
  const doc = card.ownerDocument;
  box.hidden = same.length === 0;
  all.hidden = same.length === 0;
  all.textContent = t("answer.list", { count: same.length + 1 });
  const items = same.map((item) => {
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "desk-row same-item";
    button.dataset.open = item.approvalId;
    const who = doc.createElement("strong");
    who.textContent = item.who;
    const said = doc.createElement("code");
    said.textContent = item.said;
    button.append(who, " ", said);
    button.addEventListener("click", () => open(item.approvalId));
    const row = doc.createElement("li");
    row.append(button);
    return row;
  });
  const title = doc.createElement("p");
  title.className = "kind";
  title.textContent = t("review.same", { count: same.length });
  const list = doc.createElement("ul");
  list.className = "same-list";
  list.append(...items);
  box.replaceChildren(title, list);
}
