// The inspector's DOM: the sections as a tablist (arrow keys, Home, End), the filter (`/` to reach
// it, Escape to clear it), each group as a table with a caption, and the export in a dialog to copy
// from. The words come from the model.

import { openDialog, showStatus, toast } from "@endue-ai/ui";

/**
 * @typedef {import("./sections.js").Section} Section
 * @typedef {import("./model.js").Table} Table
 * @typedef {{ show(section: Section): void, filter(query: string): void, exportJson(): void }} Actions
 */

/**
 * @param {Document} doc
 * @param {Actions} actions
 * @param {import("./words.js").Say} t
 */
export function createView(doc, actions, t) {
  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const tablist = byId("sections");
  const filter = /** @type {HTMLInputElement} */ (byId("filter"));
  const exportButton = byId("export");
  const panel = byId("panel");
  const summary = byId("summary");
  const groups = byId("groups");
  const status = byId("status");

  /**
   * @param {string} tag
   * @param {Record<string, unknown>} [props]
   * @param {Array<Node | string>} children
   */
  const el = (tag, props = {}, ...children) => {
    const node = doc.createElement(tag);
    Object.assign(node, props);
    node.append(...children);
    return node;
  };
  const tabs = () =>
    [...tablist.querySelectorAll("[role=tab]")].map((tab) => /** @type {HTMLElement} */ (tab));
  const tabOf = (/** @type {string} */ id) => tabs().find((tab) => tab.dataset.section === id);

  tablist.addEventListener("click", (event) => {
    const tab = /** @type {HTMLElement} */ (event.target).closest("[role=tab]");
    if (tab instanceof HTMLElement && tab.dataset.section)
      actions.show(/** @type {Section} */ (tab.dataset.section));
  });

  tablist.addEventListener("keydown", (event) => {
    const all = tabs();
    const at = all.indexOf(/** @type {HTMLElement} */ (doc.activeElement));
    if (at < 0) return;
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const next = all[(to + all.length) % all.length];
    const id = /** @type {Section} */ (next?.dataset.section);
    actions.show(id);
    tabOf(id)?.focus();
  });

  filter.addEventListener("input", () => actions.filter(filter.value));

  exportButton.addEventListener("click", () => actions.exportJson());

  doc.addEventListener("keydown", (event) => {
    const target = /** @type {HTMLElement} */ (event.target);
    if (target.closest?.("dialog")) return;
    if (event.key === "/" && !target.closest?.("input, textarea")) {
      event.preventDefault();
      filter.focus();
    } else if (event.key === "Escape" && target === filter && filter.value !== "") {
      event.preventDefault();
      filter.value = "";
      actions.filter("");
    }
  });

  /** @param {import("./model.js").Group} group */
  const tableOf = (group) => {
    const head = el("tr", {}, ...group.columns.map((c) => el("th", { scope: "col" }, c)));
    const rows = group.rows.map((row) => el("tr", {}, ...row.map((cell) => el("td", {}, cell))));
    if (rows.length === 0) {
      const none = el("td", { className: "none", colSpan: group.columns.length }, t("none"));
      rows.push(el("tr", {}, none));
    }
    return el(
      "table",
      {},
      el("caption", {}, group.title),
      el("thead", {}, head),
      el("tbody", {}, ...rows),
    );
  };

  return {
    /**
     * @param {Array<{ id: Section, label: string }>} list
     * @param {Section} current
     */
    sections(list, current) {
      if (
        tabs()
          .map((tab) => tab.dataset.section)
          .join() !== list.map((s) => s.id).join()
      ) {
        tablist.replaceChildren(
          ...list.map((s) => {
            const tab = el(
              "button",
              { type: "button", id: `tab-${s.id}`, className: "desk-tab" },
              s.label,
            );
            tab.setAttribute("role", "tab");
            tab.setAttribute("aria-controls", "panel");
            tab.dataset.section = s.id;
            return tab;
          }),
        );
      }
      for (const tab of tabs()) {
        const selected = tab.dataset.section === current;
        tab.textContent = list.find((s) => s.id === tab.dataset.section)?.label ?? "";
        tab.setAttribute("aria-selected", String(selected));
        tab.tabIndex = selected ? 0 : -1;
      }
      panel.setAttribute("aria-labelledby", `tab-${current}`);
    },

    /** @param {Pick<Table, "summary" | "groups">} table */
    table(table) {
      summary.textContent = table.summary;
      groups.replaceChildren(...table.groups.map(tableOf));
    },

    /** @param {import("@endue-ai/ui").Status} said */
    status(said) {
      showStatus(status, said);
    },

    /** @param {string} json */
    exported(json) {
      const text = /** @type {HTMLTextAreaElement} */ (
        el("textarea", { id: "export-text", className: "desk-field", readOnly: true, value: json })
      );
      text.spellcheck = false;
      text.setAttribute("aria-label", t("export"));
      const copy = el("button", {
        type: "button",
        className: "desk-btn desk-btn-primary",
        textContent: t("copy"),
      });
      copy.addEventListener("click", async () => {
        text.focus();
        text.select();
        try {
          await doc.defaultView?.navigator.clipboard.writeText(text.value);
          toast(t("copied"), { tone: "success" });
        } catch {
          // A frame without a gesture or the clipboard API: the text is selected to copy by hand.
          toast(t("selected"));
        }
      });
      showStatus(status, "");
      openDialog({
        title: t("export"),
        body: text,
        actions: [copy],
        wide: true,
        focus: () => text,
      });
      text.setSelectionRange(0, 0);
    },
  };
}
