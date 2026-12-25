// The detail of one listener: how it was started, every port its process holds, and why it was left.
import { nameOf } from "@endue-ai/owners/kinds.js";
import { h, write } from "./dom.js";
import { markOf } from "./marks.js";
import { chainOf } from "./model.js";

/**
 * @param {{
 *   doc: Document,
 *   app: Pick<ReturnType<typeof import("./app.js").createPorts>, "state" | "select" | "watches">,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 *   clock: { now(): number },
 *   platform: string | undefined,
 * }} deps
 */
export function mountDetail({ doc, app, say, clock, platform }) {
  const find = (/** @type {string} */ selector) =>
    /** @type {HTMLElement} */ (doc.querySelector(selector));
  const [detail, title, close] = [find("#detail"), find("#detail h2"), find("#detail button")];
  const [why, facts, more] = [find("#why"), find("#facts"), find("#more")];
  const { state } = app;
  const { t } = say;
  /** What `more` shows now: it is made anew only when that is another, so a selection in it stays. */
  let shown = "";

  close.addEventListener("click", () => app.select(null));
  const selected = () => state.rows.find(({ id }) => id === state.selected);
  find("#watch-port").addEventListener("click", () => {
    const row = selected();
    if (row) void app.watches.add({ kind: "port", port: row.port });
  });
  find("#watch-project").addEventListener("click", () => {
    const name = selected()?.project?.name;
    if (name) void app.watches.add({ kind: "project", project: name });
  });

  /** @typedef {import("./model.js").Row} Row */

  /** What is known of it, a line for each. @param {Row} row */
  function factsOf(row) {
    const owner = h(
      doc,
      "span",
      { class: "owner" },
      markOf(doc, row.owner.kind),
      say.owner(row.owner),
    );
    const lines = [
      ["process", say.process(row) + (row.pid === null ? "" : ` (${row.pid})`)],
      ["owner", owner],
      ["reach", say.reach(row.reach)],
      ["project", say.project(row.project)],
      ["folder", row.folder ?? ""],
      ["started", say.started(row, clock.now())],
      ["cpu", say.cpu(row.cpu)],
      ["memory", say.memory(row.memory)],
    ];
    return lines.flatMap(([name, value]) =>
      value
        ? [h(doc, "dt", {}, t(`detail.${name}`)), h(doc, "dd", { "data-fact": `${name}` }, value)]
        : [],
    );
  }

  /** The processes from its owner down to it. @param {Row} row */
  function treeOf(row) {
    const chain = state.sample ? chainOf(row, state.sample) : [];
    return chain.map(({ pid, command }, at) => {
      const name = nameOf(command, /** @type {"macos"} */ (platform));
      const item = h(doc, "li", { "aria-current": pid === row.pid }, name);
      item.append(h(doc, "span", { class: "desk-muted" }, String(pid)));
      item.style.setProperty("--depth", String(at));
      return item;
    });
  }

  /** Every port the same process holds. @param {Row} row */
  const portsOf = (row) =>
    (row.pid === null ? [row] : state.rows.filter((one) => one.pid === row.pid))
      .sort((a, b) => a.port - b.port)
      .map((one) =>
        h(
          doc,
          "li",
          { "data-reach": one.reach },
          h(doc, "span", {}, String(one.port)),
          h(doc, "span", { class: "reach" }, say.reach(one.reach)),
        ),
      );

  /** @param {Row} row */
  function moreOf(row) {
    const tree = treeOf(row);
    const part = (/** @type {string} */ id, /** @type {Node} */ body) => [
      h(doc, "h3", {}, t(`detail.${id}`)),
      body,
    ];
    return [
      ...(tree.length > 0 ? part("tree", h(doc, "ol", { class: "tree" }, ...tree)) : []),
      ...part("ports", h(doc, "ul", { class: "ports" }, ...portsOf(row))),
      ...(row.command
        ? part("command", h(doc, "pre", { class: "desk-code is-wrap" }, row.command))
        : []),
    ];
  }

  return {
    /** Show the row the app has selected, or nothing. */
    show() {
      const row = selected();
      detail.hidden = !row;
      if (!row) return;
      write(title, t("row.port", { port: row.port }));
      why.hidden = !row.left;
      write(find("#why strong"), t("left.title"));
      write(find("#why span"), say.left(row));
      facts.replaceChildren(...factsOf(row));
      find("#stop-open").hidden = row.pid === null;
      const on = app.watches.list().filter((one) => one.on);
      find("#watch-port").hidden = on.some(({ port }) => port === row.port);
      find("#watch-project").hidden =
        !row.project || on.some(({ project }) => project === row.project?.name);
      facts.dataset.reach = row.reach;
      const next = moreOf(row);
      const text = `${row.id} ${next.map((el) => /** @type {Element} */ (el).outerHTML).join("")}`;
      if (text === shown) return;
      shown = text;
      more.replaceChildren(...next);
    },
    focus: () => close.focus(),
  };
}
