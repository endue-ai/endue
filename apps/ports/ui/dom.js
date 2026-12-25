// Elements built from data. What a program or a person wrote is always text, never markup.

/**
 * An HTML element; an attribute that is undefined or false is left out.
 * @param {Document} doc @param {string} tag
 * @param {Record<string, string | number | boolean | undefined>} [attrs]
 * @param {Array<Node | string | undefined>} children
 */
export function h(doc, tag, attrs = {}, ...children) {
  const el = doc.createElement(tag);
  for (const [name, value] of Object.entries(attrs))
    if (value !== undefined && value !== false) el.setAttribute(name, String(value));
  el.append(...children.filter((child) => child !== undefined));
  return el;
}

/** Set an element's text, only when it is another. @param {Element} el @param {string} text */
export function write(el, text) {
  if (el.textContent !== text) el.textContent = text;
}
