// The list: every item of the snapshot, as a tree whose branches open and close, and what is known of
// the one that is chosen.
import { h } from "./dom.js";

/**
 * Its rows, one under another: those of a branch follow it while it is open.
 * @param {Document} doc @param {{say: (label: any) => string, choose: (id: string) => void}} page
 */
export function hierarchy(doc, root, { selected, expanded, say, choose }) {
  const rows = [];
  const add = (item, depth) => {
    const count = item.children.length;
    const open = count > 0 && expanded.has(item.id);
    const label = say(item.label);
    const row = h(
      doc,
      "div",
      {
        class: "desk-tree-row",
        role: "treeitem",
        "data-id": item.id,
        "aria-level": depth + 1,
        "aria-selected": String(item.id === selected),
        "aria-expanded": count ? String(open) : undefined,
        style: `--desk-depth: ${depth}`,
        title: label,
      },
      h(doc, "span", { class: "desk-tree-twisty", "aria-hidden": "true" }),
      h(doc, "span", { class: "desk-tree-name" }, label),
      count > 0 && h(doc, "span", { class: "desk-tree-meta" }, String(count)),
    );
    row.onclick = () => choose(item.id);
    rows.push(row);
    if (open) for (const child of item.children) add(child, depth + 1);
  };
  add(root, 0);
  return rows;
}

/** The way to an item from the computer, each thing it is in a press away. */
export function way(doc, parents, { t, say, choose }) {
  const step = (item) => {
    const button = h(doc, "button", { type: "button", class: "desk-crumb" }, say(item.label));
    button.onclick = () => choose(item.id);
    return h(doc, "li", {}, button);
  };
  return h(
    doc,
    "nav",
    { "aria-label": t("hierarchy") },
    h(doc, "ol", { class: "desk-crumbs" }, parents.map(step)),
  );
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
