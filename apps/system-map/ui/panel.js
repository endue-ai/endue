// Beside the map: the paths this reading shows, or what is known of the chosen item. It says in
// words what the lines say, so nothing on the map is told by a drawing alone.
import { h } from "./dom.js";
import { fields } from "./hierarchy.js";

function pathRow(doc, { id, leaves, steps }, i, { t, say, path, pick }) {
  const attrs = { type: "button", class: "desk-btn desk-btn-quiet", "data-path-id": id };
  const row = h(
    doc,
    "button",
    { ...attrs, "aria-pressed": String(id === path) },
    h(doc, "span", { class: "number" }, String(i + 1)),
    h(
      doc,
      "span",
      { class: "desk-list-text" },
      h(
        doc,
        "span",
        { class: "path-head" },
        h(doc, "span", { class: "desk-list-title" }, t(`path.${id}`)),
        h(doc, "span", { class: "desk-list-meta" }, t(leaves ? "path.leaves" : "path.stays")),
        h(doc, "span", { class: "end", "data-out": String(leaves), "aria-hidden": "true" }),
      ),
      h(doc, "span", { class: "steps" }, steps.map(say).join(" → ")),
    ),
  );
  row.onclick = () => pick(id);
  return h(doc, "li", { class: "desk-list-row" }, row);
}

/** The paths, numbered as their lines are. Choosing one shows only its lines. */
export function pathList(doc, map, words) {
  const { t } = words;
  const title = h(doc, "h2", { class: "desk-list-header" }, t("path.title"));
  if (!map.paths.length) return [title, h(doc, "p", { class: "desk-muted" }, t("path.none"))];
  title.append(" ", h(doc, "span", { class: "desk-list-count" }, String(map.paths.length)));
  const rows = map.paths.map((path, i) => pathRow(doc, path, i, words));
  return [title, h(doc, "ol", {}, rows)];
}

/** One item: its fields, then each use and link it takes part in, as a sentence. */
export function itemDetails(doc, map, item, spot, words) {
  const { t, say, back } = words;
  const label = new Map(
    [map.mac, ...map.branches.flatMap((branch) => branch.cells), ...map.outside].map((it) => [
      it.id,
      say(it.label),
    ]),
  );
  const ends = ({ from, to }) => ({ from: label.get(from), to: label.get(to) });
  const mine = (it) => it.from === spot || it.to === spot;
  const relations = [
    ...map.uses.filter(mine).map((use) => t("map.use", { ...ends(use), how: say(use.label) })),
    ...map.links.filter(mine).map((link) => t("map.link", ends(link))),
  ];
  const button = h(doc, "button", { type: "button", class: "desk-btn desk-btn-quiet" }, t("back"));
  button.onclick = back;
  const title = label.get(spot) ?? say(item.label);
  return [
    h(doc, "div", { class: "item-head" }, h(doc, "h2", {}, title), button),
    relations.length > 0 &&
      h(
        doc,
        "ul",
        { class: "relations" },
        relations.map((r) => h(doc, "li", {}, r)),
      ),
    fields(doc, item, words),
  ].filter(Boolean);
}
