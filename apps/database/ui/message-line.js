// A run's Messages tab: its lines, each its words, and the press beside it when it offers one (Allow
// connecting to a refused server, ADR 0335), which calls the action it names. Drawn again, the list
// keeps the lines it has and adds those that came, so a run that says much is not drawn from its
// first line each time.

import { el } from "./dom.js";

/**
 * @param {Document} doc
 * @param {import("./tabs.js").Line} line
 * @param {(action: string, ...args: unknown[]) => unknown} act
 */
export function lineOf(doc, line, act) {
  const li = el(doc, "li", { class: `line ${line.level}` }, line.text);
  const offer = line.act;
  if (!offer) return li;
  const press = el(doc, "button", { type: "button", class: "desk-btn line-act" }, offer.label);
  press.addEventListener("click", () => act(offer.action, ...offer.args));
  li.append(press);
  return li;
}

/**
 * The Messages tab's list in `host`, with these lines; `fresh` starts another list at its top.
 * @param {Document} doc @param {(action: string, ...args: unknown[]) => unknown} act
 */
export function createMessages(doc, act) {
  /** @type {WeakMap<import("./tabs.js").Line, HTMLElement>} */
  const made = new WeakMap();
  const itemOf = (/** @type {import("./tabs.js").Line} */ line) => {
    const item = made.get(line) ?? lineOf(doc, line, act);
    made.set(line, item);
    return item;
  };
  return (
    /** @type {HTMLElement} */ host,
    /** @type {import("./tabs.js").Line[]} */ lines,
    /** @type {boolean} */ fresh,
  ) => {
    const items = lines.map(itemOf);
    let list = /** @type {Element | null} */ (host.firstElementChild);
    if (fresh || !list?.matches(".messages")) {
      list = el(doc, "ul", { class: "messages" });
      host.replaceChildren(list);
    }
    const kept = new Set(items);
    for (const item of [...list.children])
      if (!kept.has(/** @type {HTMLElement} */ (item))) item.remove();
    let at = list.firstChild;
    for (const item of items) {
      if (item === at) at = at.nextSibling;
      else list.insertBefore(item, at);
    }
  };
}
