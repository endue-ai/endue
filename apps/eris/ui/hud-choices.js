// The choices of a numbered list on Eris's island (`hud.js`, ADR 0604), or the answers a question
// of hers offers (ADR 0966): the kit's buttons, each with its number before its words, picked with a
// press as with its number said.

/** @typedef {(id: string, params?: Record<string, string | number>) => string} Say */

/**
 * Whether what `view` offers answers a question of its own kind, which waits for the person as one
 * with a yes and a no does.
 * @param {{ state?: string, choices: string[] }} view
 */
export const offers = (view) => Boolean(view.state) && view.choices.length > 0;

/**
 * Draw `choices` into `list`; none hides it.
 * @param {Document} doc
 * @param {HTMLElement} list
 * @param {string[]} choices
 * @param {Say} t
 */
export function drawChoices(doc, list, choices, t) {
  list.replaceChildren(
    ...choices.map((choice, i) => {
      const button = doc.createElement("button");
      button.className = "desk-btn";
      button.type = "button";
      button.dataset.n = String(i + 1);
      const n = doc.createElement("span");
      n.className = "n";
      n.textContent = String(i + 1);
      button.append(n, choice);
      const item = doc.createElement("li");
      item.append(button);
      return item;
    }),
  );
  list.hidden = choices.length === 0;
  list.setAttribute("aria-label", t("hud.choices"));
}
