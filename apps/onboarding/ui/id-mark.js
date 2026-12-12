// endue ID by its mark: wherever the sign-in names "endue ID", its "ID" is the purple ID logo, a
// rounded badge in the theme's purple (`chart-4`), so the account reads as endue ID at a glance.

/** @param {string} tag @param {string} className @param {string} [text] */
function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const NAME = "endue ID";

/** The mark: "endue" and the purple ID badge, read as "endue ID". */
export function idMark(className = "endue-id") {
  const mark = element("span", className);
  mark.append("endue ", element("b", "id-mark", "ID"));
  return mark;
}

/** `text` with each "endue ID" in it drawn as the mark; text without it stays plain. */
export function withIdMark(text) {
  const parts = text.split(NAME);
  /** @type {Array<Node | string>} */
  const out = [];
  parts.forEach((part, i) => {
    if (i > 0) out.push(idMark());
    if (part) out.push(part);
  });
  return out;
}
