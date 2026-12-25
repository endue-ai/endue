// The view's small makers: an element with its properties and children, and the design system's
// warning callout for a broad grant or a costly act (SH-12).

/**
 * @param {Document} doc
 * @param {import("./words.js").Say} t
 */
export function makers(doc, t) {
  /**
   * @param {string} tag
   * @param {Record<string, unknown>} [props]
   * @param {Array<Node | string>} children
   */
  const el = (tag, props = {}, ...children) => {
    const node = doc.createElement(tag);
    Object.assign(node, props);
    node.append(...children);
    return node;
  };
  /** A broad grant's or a costly act's warning, as the design system's warning callout (SH-12). */
  const warning = (/** @type {string} */ text, title = t("warn.title")) => {
    const icon = el("span", { className: "desk-callout-icon" });
    icon.setAttribute("aria-hidden", "true");
    icon.append(el("desk-icon"));
    icon.firstElementChild?.setAttribute("name", "alert");
    icon.firstElementChild?.setAttribute("size", "14");
    const body = el(
      "div",
      { className: "desk-callout-body" },
      el("strong", { className: "desk-callout-title" }, title),
      ` ${text}`,
    );
    const callout = el("div", { className: "desk-callout warning" }, icon, body);
    callout.dataset.tone = "warning";
    return callout;
  };
  return { el, warning };
}
