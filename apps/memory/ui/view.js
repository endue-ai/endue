// The memory inspector's page: a search field, the kinds as tabs, the list with Edit and Forget on
// each fact (Forget on each conversation; a long entry in a few lines until Show all), a field to add
// a fact, and Forget everything (asked first, controller.js). Native controls with the base
// sheet's kit classes (desk-btn, desk-field, desk-tab), so the design system in force draws them.
// Text is set as text, never as HTML.
import { showStatus } from "@endue-ai/ui";
import { FILTERS, LABELS } from "./model.js";

/** How long a status line that is not a failure stays, so the list gets its room back. */
export const STATUS_MS = 6000;

/**
 * @typedef {import("./controller.js").Shown} Shown
 * @typedef {import("./model.js").Filter} Filter
 * @typedef {{ filter(f: Filter): void, search(words: string): void, edit(id: string): void,
 *   cancel(): void, save(id: string, text: string): void, add(text: string): void,
 *   forget(id: string): void, forgetAll(): void }} Actions
 */

/**
 * @param {Document} doc
 * @param {Actions} actions
 * @param {{ t(id: string, params?: Record<string, string | number>): string, language(): string }} messages
 */
export function createView(doc, actions, messages) {
  /** @type {(id: string, params?: Record<string, string | number>) => string} */
  const t = (id, params) => messages.t(id, params);
  const pick = (selector) => /** @type {HTMLElement} */ (doc.querySelector(selector));
  const tabs = pick("#kinds");
  const list = pick("#entries");
  const status = pick("#status");
  const search = /** @type {HTMLInputElement} */ (pick("#search"));
  const fact = /** @type {HTMLInputElement} */ (pick("#new-fact"));
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let clearing;

  const el = (tag, props = {}, ...children) => {
    const node = doc.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === "text") node.textContent = value;
      else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
      else if (value !== undefined && value !== false)
        node.setAttribute(key, value === true ? "" : value);
    }
    node.append(...children.filter(Boolean));
    return node;
  };
  const button = (label, onclick, extra = {}) =>
    el("button", { type: "button", class: "desk-btn", text: label, onclick, ...extra });

  search.addEventListener("input", () => actions.search(search.value));
  pick("#remember-form").addEventListener("submit", (event) => {
    event.preventDefault();
    actions.add(fact.value);
    fact.value = "";
  });
  pick("#forget-all").addEventListener("click", () => actions.forgetAll());
  // Arrow keys move between the tabs, as a tablist's do.
  tabs.addEventListener("keydown", (event) => {
    const all = [...tabs.querySelectorAll("[role=tab]")];
    const at = all.indexOf(/** @type {Element} */ (doc.activeElement));
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step || at < 0) return;
    event.preventDefault();
    const next = /** @type {HTMLElement} */ (all[(at + step + all.length) % all.length]);
    next.focus();
    next.click();
  });

  const editor = (row) => {
    const field = el("textarea", { class: "desk-field", "aria-label": t("row.editor"), rows: "2" });
    field.value = row.text;
    const form = el(
      "form",
      {
        class: "editor",
        onsubmit: (event) => {
          event.preventDefault();
          actions.save(row.id, field.value);
        },
      },
      field,
      el(
        "div",
        { class: "actions" },
        button(t("row.save"), undefined, { type: "submit" }),
        button(t("row.cancel"), () => actions.cancel()),
      ),
    );
    field.addEventListener("keydown", (event) => {
      if (event.key === "Escape") actions.cancel();
    });
    queueMicrotask(() => field.focus());
    return form;
  };

  /** The long rows the person opened whole, kept across redraws. */
  const whole = new Set();

  /** "Show all" on a long row: its few lines, or all of it. */
  const toggle = (row) => {
    const shut = () => !whole.has(row.id);
    const control = button(shut() ? t("row.showAll") : t("row.showLess"), undefined, {
      class: "desk-btn desk-btn-quiet more",
      "aria-expanded": String(!shut()),
    });
    control.addEventListener("click", () => {
      if (shut()) whole.add(row.id);
      else whole.delete(row.id);
      control.closest("li")?.classList.toggle("clamped", shut());
      control.textContent = shut() ? t("row.showAll") : t("row.showLess");
      control.setAttribute("aria-expanded", String(!shut()));
    });
    return control;
  };

  const item = (row, editing) =>
    el(
      "li",
      {
        class: `entry entry-${row.kind}${row.long && !editing && !whole.has(row.id) ? " clamped" : ""}`,
        "data-id": row.id,
      },
      editing
        ? editor(row)
        : el(
            "div",
            { class: "body" },
            el("p", {
              class: "text",
              text: row.kind === "episode" ? t("row.asked", { text: row.text }) : row.text,
            }),
            row.answer !== undefined ? el("p", { class: "answer", text: row.answer }) : null,
            row.snippet ? el("p", { class: "snippet", text: row.snippet }) : null,
            el(
              "p",
              { class: "meta" },
              row.meta,
              ...row.tags.map((tag) => el("span", { class: "tag", text: tag })),
              row.long ? toggle(row) : null,
            ),
          ),
      editing
        ? null
        : el(
            "div",
            { class: "actions" },
            row.kind === "fact"
              ? button(t("row.edit"), () => actions.edit(row.id), {
                  "aria-label": t("row.editLabel", { text: row.text }),
                })
              : null,
            button(t("row.forget"), () => actions.forget(row.id), {
              "aria-label": t("row.forgetLabel", { text: row.text }),
            }),
          ),
    );

  /** Set when the language changed: the next drawing keeps what is typed in an open editor. */
  let keep = false;

  return {
    /** The page's own words, again, in the desk's language; what is typed stays. */
    words() {
      for (const [name, set] of /** @type {const} */ ([
        ["t", (node, text) => (node.textContent = text)],
        ["label", (node, text) => node.setAttribute("aria-label", text)],
        ["placeholder", (node, text) => node.setAttribute("placeholder", text)],
      ])) {
        for (const node of doc.querySelectorAll(`[data-${name}]`))
          set(node, t(/** @type {HTMLElement} */ (node).dataset[name] ?? ""));
      }
      doc.title = t("title");
      doc.documentElement.lang = messages.language();
      keep = true;
    },
    /** @param {Shown} shown */
    show(shown) {
      const draft = keep ? list.querySelector(".editor textarea") : null;
      const typed = draft instanceof HTMLTextAreaElement ? draft : null;
      const kept = typed && {
        value: typed.value,
        from: typed.selectionStart,
        to: typed.selectionEnd,
      };
      keep = false;
      tabs.replaceChildren(
        ...FILTERS.map((f) =>
          el("button", {
            type: "button",
            class: "desk-tab",
            role: "tab",
            "data-filter": f,
            "aria-selected": String(f === shown.filter),
            tabindex: f === shown.filter ? "0" : "-1",
            text: t(LABELS[f]),
            onclick: () => actions.filter(f),
          }),
        ),
      );
      list.replaceChildren(
        ...(shown.rows.length
          ? shown.rows.map((row) => item(row, row.id === shown.editing))
          : [el("li", { class: "empty", text: shown.empty })]),
      );
      const field = list.querySelector(".editor textarea");
      if (kept && field instanceof HTMLTextAreaElement) {
        field.value = kept.value;
        field.setSelectionRange(kept.from, kept.to);
      }
      pick("#more").hidden = !shown.more;
      // Nothing of the kind shown to forget; a search may hide what there is.
      /** @type {HTMLButtonElement} */ (pick("#forget-all")).disabled =
        !shown.rows.length && !shown.query;
    },
    /**
     * Say something on the status line: a sentence for a few seconds, a failure until the next one or
     * until the person closes it; with `act`, a button after the sentence for as long as it shows
     * (Undo, ER-15).
     * @param {import("@endue-ai/ui").Status} said
     * @param {{ label: string, run(): void }} [act]
     */
    status(said, act = undefined) {
      clearTimeout(clearing);
      const clear = () => showStatus(status, "");
      if (typeof said !== "string") return showStatus(status, said);
      const run = () => {
        clear();
        act?.run();
      };
      const undo = act && button(act.label, run, { class: "desk-btn desk-btn-quiet" });
      showStatus(status, undo ? el("span", {}, said, " ", undo) : said);
      if (said) clearing = setTimeout(clear, STATUS_MS);
    },
  };
}
