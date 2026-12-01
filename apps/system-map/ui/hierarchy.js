// The list: every item of the snapshot, as a hierarchy whose branches open and close.
import { h } from "./dom.js";

/** @param {Document} doc @param {{say: (label: any) => string, choose: (id: string) => void}} page */
export function hierarchy(doc, root, { selected, expanded, say, choose }) {
  const row = (item) => {
    const branch = item.children.length > 0;
    const open = expanded.has(item.id);
    const label = say(item.label);
    const button = h(
      doc,
      "button",
      {
        type: "button",
        class: "desk-btn desk-btn-quiet node",
        "data-id": item.id,
        "aria-current": String(item.id === selected),
        "aria-expanded": branch ? String(open) : undefined,
        title: label,
      },
      h(doc, "span", { class: "marker", "aria-hidden": "true" }, branch ? (open ? "▾" : "▸") : "·"),
      h(doc, "span", { class: "node-label" }, label),
      branch && h(doc, "span", { class: "count" }, String(item.children.length)),
    );
    button.onclick = () => choose(item.id);
    return h(doc, "li", {}, button, branch && open && h(doc, "ul", {}, item.children.map(row)));
  };
  return h(doc, "ul", {}, row(root));
}

/** What the reports say about one item. @param {(key: string) => string} t */
export function fields(doc, item, { t, say }) {
  const values = Object.entries(item.fields);
  if (item.children.length) values.unshift(["items", item.children.length]);
  const known = values.filter(([, value]) => value != null && value !== "");
  return h(
    doc,
    "dl",
    {},
    known.map(([key, value]) =>
      h(
        doc,
        "div",
        { class: "field" },
        h(doc, "dt", {}, t(`field.${key}`)),
        h(doc, "dd", {}, say(value)),
      ),
    ),
  );
}
