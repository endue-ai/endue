// Small helpers to build the page's elements and its SVG charts.

export const SVG = "http://www.w3.org/2000/svg";

/**
 * An element with attributes (a false or undefined one is left out) and children.
 * @param {Document} doc
 * @param {string} tag
 * @param {Record<string, string | number | boolean | undefined>} [attrs]
 * @param {Array<Node | string | undefined | false>} children
 */
export function el(doc, tag, attrs = {}, ...children) {
  const node = doc.createElement(tag);
  set(node, attrs);
  for (const child of children) if (child || child === "") node.append(child);
  return node;
}

/**
 * An SVG element with attributes.
 * @param {Document} doc
 * @param {string} tag
 * @param {Record<string, string | number | boolean | undefined>} [attrs]
 */
export function svg(doc, tag, attrs = {}) {
  const node = doc.createElementNS(SVG, tag);
  set(node, attrs);
  return node;
}

/** @param {Element} node @param {Record<string, string | number | boolean | undefined>} attrs */
function set(node, attrs) {
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    node.setAttribute(name, value === true ? "" : String(value));
  }
}

/**
 * A number a person can reach by Tab: hover and focus show where it comes from and when.
 * @param {Document} doc
 * @param {string} text
 * @param {string} tip
 */
export function number(doc, text, tip) {
  return el(doc, "span", { class: "num", tabindex: 0, "data-tip": tip }, text);
}

/** Remove every child. @param {Element} node */
export const empty = (node) => node.replaceChildren();
