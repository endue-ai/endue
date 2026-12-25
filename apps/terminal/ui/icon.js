/** An icon of the desk's set. @param {Document} doc @param {string} name @param {"14" | "16"} [size] */
export function icon(doc, name, size = "16") {
  const el = doc.createElement("desk-icon");
  el.setAttribute("name", name);
  el.setAttribute("size", size);
  return el;
}
