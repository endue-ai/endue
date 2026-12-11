// The sweep's review: every process left behind with why, how long and how much, none checked, the
// sum of what is checked, and Stop, filled once something is checked.
import { h } from "./dom.js";

/**
 * @param {{
 *   doc: Document,
 *   app: Pick<ReturnType<typeof import("./app.js").createPorts>, "sweep">,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 * }} deps
 */
export function mountSweep({ doc, app, say }) {
  const { t } = say;
  const { sweep } = app;
  const dialog = /** @type {HTMLDialogElement} */ (doc.querySelector("#sweep"));
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    sweep.close();
  });

  /** One process, with its box. @param {import("./left.js").Left} one */
  function entryOf(one) {
    const box = /** @type {HTMLInputElement} */ (
      h(doc, "input", { type: "checkbox", class: "desk-check", value: one.pid })
    );
    box.checked = sweep.checked(one.pid);
    box.addEventListener("change", () => sweep.check(one.pid, box.checked));
    const ports = one.ports.length
      ? t("stop.ports", { ports: one.ports.join(", ") })
      : t("stop.noPorts");
    const age = say.time(sweep.at() - Date.parse(one.since), true);
    const facts = t("sweep.entry", { ports, age, memory: say.memory(one.memory) });
    return h(
      doc,
      "li",
      { class: "desk-list-row" },
      h(
        doc,
        "label",
        { class: "desk-list-text" },
        h(doc, "span", { class: "desk-list-title" }, box, ` ${one.process} (${one.pid})`),
        h(doc, "span", { class: "desk-list-desc" }, one.reason),
        h(doc, "span", { class: "desk-list-desc" }, facts),
      ),
    );
  }

  return {
    /** Show the sweep as it stands, or close it. */
    show() {
      if (!sweep.shown()) {
        if (dialog.open) dialog.close?.();
        dialog.removeAttribute("open");
        return;
      }
      const items = sweep.items();
      const focused = /** @type {HTMLInputElement | null} */ (doc.activeElement);
      const again = dialog.contains(focused) ? focused?.value : undefined;
      const some = sweep.sum() > 0;
      const stop = h(
        doc,
        "button",
        { type: "button", class: `desk-btn${some ? " desk-btn-danger" : ""}`, disabled: !some },
        t("sweep.stop"),
      );
      stop.addEventListener("click", () => void sweep.stop());
      const cancel = h(doc, "button", { type: "button", class: "desk-btn" }, t("stop.cancel"));
      cancel.addEventListener("click", () => sweep.close());
      const memory = say.memory(sweep.total());
      dialog.replaceChildren(
        h(doc, "h2", { id: "sweep-title" }, t("sweep.title")),
        h(
          doc,
          "p",
          { class: "lead" },
          items.length ? t("sweep.lead", { count: items.length, memory }) : t("sweep.none"),
        ),
        h(doc, "ul", { class: "desk-list" }, ...items.map(entryOf)),
        h(
          doc,
          "p",
          { class: "notes", role: "status" },
          t("sweep.checked", { memory: say.memory(sweep.sum()) }),
        ),
        h(doc, "div", { class: "actions" }, cancel, stop),
      );
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") dialog.showModal();
        else dialog.setAttribute("open", "");
      }
      const box = again && dialog.querySelector(`input[value="${again}"]`);
      /** @type {HTMLElement | null} */ (box || dialog.querySelector("input, button"))?.focus();
    },
  };
}
