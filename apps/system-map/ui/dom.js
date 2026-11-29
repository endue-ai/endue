// Elements built from data. A name read from a report is always text, never markup.

const SVG = "http://www.w3.org/2000/svg";

function build(el, attrs, children) {
  for (const [name, value] of Object.entries(attrs))
    if (value !== undefined && value !== false) el.setAttribute(name, String(value));
  el.append(...children.flat().filter((child) => child !== undefined && child !== false));
  return el;
}

/** An HTML element. */
export const h = (doc, tag, attrs = {}, ...children) =>
  build(doc.createElement(tag), attrs, children);

/** An SVG element. */
export const s = (doc, tag, attrs = {}, ...children) =>
  build(doc.createElementNS(SVG, tag), attrs, children);

/** SVG elements from [tag, attributes] pairs. */
export const shapes = (doc, list) => list.map(([tag, attrs]) => s(doc, tag, attrs));

/** Points as an SVG attribute holds them. */
export const join = (points) =>
  points.map(([x, y]) => `${Math.round(x * 10) / 10},${Math.round(y * 10) / 10}`).join(" ");
