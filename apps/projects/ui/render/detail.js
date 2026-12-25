// The open work's details in the sheet beside the view: its title, its key and source, the status,
// priority and dates the person can change when its connector provides task.move and task.update, the
// rest as facts, its text, and a button to its original on the web.
import { dateField } from "@endue-ai/ui";
import { rankTitle } from "../adapters/common.js";
import { systemTitle } from "../adapters/index.js";
import { t } from "../words.js";
import { h } from "./dom.js";

/**
 * @typedef {import("../present.js").Detail} Detail
 * @typedef {{ command(id: string, args?: Record<string, unknown>): unknown }} Actions
 */

/** A select of choices, the current one picked. */
function choice(
  /** @type {Document} */ doc,
  /** @type {string} */ field,
  /** @type {Array<[string, string]>} */ options,
  /** @type {string} */ current,
  /** @type {boolean} */ enabled,
) {
  const select = /** @type {HTMLSelectElement} */ (
    h(
      doc,
      "select",
      { class: "desk-field", "data-field": field, disabled: !enabled },
      options.map(([value, text]) => h(doc, "option", { value, text })),
    )
  );
  select.value = current;
  return select;
}

/**
 * The sheet's parts stay the page's, so the place in a long text is kept while the same work is drawn again.
 * @param {Document} doc @param {HTMLElement} aside @param {Detail | null} detail @param {Actions} actions
 */
export function renderDetail(doc, aside, detail, actions) {
  const part = (/** @type {string} */ name) =>
    /** @type {HTMLElement} */ (aside.querySelector(name));
  const [body, foot] = [part(".desk-dialog-body"), part(".desk-dialog-foot")];
  aside.hidden = detail === null;
  body.replaceChildren();
  foot.replaceChildren();
  if (!detail) return;
  const w = detail.work;
  const statuses = detail.statuses.includes(w.status)
    ? detail.statuses
    : [w.status, ...detail.statuses];
  const status = choice(
    doc,
    "status",
    statuses.map((s) => [s, s]),
    w.status,
    detail.canMove,
  );
  status.addEventListener("change", () =>
    actions.command("endue.projects.move", { status: status.value }),
  );
  const priority = choice(
    doc,
    "priority",
    [0, 1, 2, 3, 4].map((rank) => [
      String(rank),
      rank === 0 ? t("priority.none") : rankTitle(rank),
    ]),
    String(w.priority ?? 0),
    detail.canUpdate,
  );
  priority.addEventListener("change", () =>
    actions.command("endue.projects.update", {
      priority: priority.value === "0" ? null : Number(priority.value),
    }),
  );
  /** A date field, with a month to pick from beside it, that clears to null. */
  const date = (/** @type {"start" | "due"} */ field) => {
    const input = /** @type {HTMLInputElement} */ (
      h(doc, "input", {
        type: "date",
        class: "desk-field",
        "data-field": field,
        value: w[field] ?? "",
        disabled: !detail.canUpdate,
      })
    );
    input.addEventListener("change", () =>
      actions.command("endue.projects.update", { [field]: input.value || null }),
    );
    return input;
  };
  const [start, due] = [date("start"), date("due")];
  const row = (/** @type {string} */ name, /** @type {HTMLElement} */ control) =>
    h(doc, "label", { class: "desk-form-field" }, [
      h(doc, "span", { text: t(`field.${name}`) }),
      control,
    ]);
  const places = { source: detail.source, system: systemTitle(w.system, w.source.connector) };
  const why =
    detail.canMove && detail.canUpdate
      ? null
      : h(doc, "p", {
          class: "desk-hint",
          text: detail.canMove
            ? t("detail.noUpdate", places)
            : detail.canUpdate
              ? t("detail.noMove", places)
              : t("detail.noMoveOrUpdate", places),
        });
  const original = w.url
    ? h(doc, "button", {
        type: "button",
        class: "desk-btn",
        title: t("detail.originalTitle"),
        text: t("detail.openIn", { system: systemTitle(w.system, w.source.connector) }),
      })
    : null;
  original?.addEventListener("click", () => actions.command("endue.projects.open-original", {}));
  part("#detail-title").textContent = w.title;
  part("#detail-place").replaceChildren(
    w.ref ? h(doc, "span", { class: "ref", text: w.ref }) : "",
    w.ref ? " " : "",
    h(doc, "span", { class: `system ${w.system}`, text: detail.source }),
  );
  body.append(
    h(doc, "div", { class: "desk-form is-side" }, [
      row("status", status),
      row("priority", priority),
      row("start", start),
      row("due", due),
    ]),
    why ?? "",
    h(
      doc,
      "dl",
      {},
      detail.facts.flatMap((f) => [
        h(doc, "dt", { text: f.title }),
        h(doc, "dd", { text: f.text }),
      ]),
    ),
    w.body ? h(doc, "p", { class: "body", text: w.body }) : "",
  );
  foot.append(original ?? "");
  foot.hidden = original === null;
  if (aside.dataset.key !== w.key) body.scrollTop = 0;
  aside.dataset.key = w.key;
  for (const input of [start, due]) dateField(input, { weekStart: () => detail.weekStart });
}
