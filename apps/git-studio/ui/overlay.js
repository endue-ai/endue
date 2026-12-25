// What floats over the window: a small form that asks, in the design system's dialog (ADR 0956; a yes or
// no is its `confirmDialog`), and a context menu, both answered from the keyboard too.

import { openDialog } from "@endue-ai/ui";
import { h, icon } from "./dom.js";
import { t } from "./words.js";

/**
 * @typedef {{ name: string, label: string, kind?: "text" | "check" | "select" | "textarea", value?: string | boolean,
 *   placeholder?: string, options?: { value: string, label: string }[], hint?: string, mono?: boolean }} Field
 * @typedef {{ title: string, body?: string | HTMLElement, fields?: Field[], action: string, danger?: boolean,
 *   check?(values: Record<string, string | boolean>): string | null }} Ask
 * @typedef {{ label: string, icon?: keyof typeof import("./icons.js").ICONS, hint?: string, danger?: boolean,
 *   disabled?: boolean, run?(): void, items?: MenuItem[] }} MenuEntry
 * @typedef {MenuEntry | "-"} MenuItem
 */

/**
 * Ask the person; resolves with the fields' values, or null when it is closed without them.
 * @param {Ask} spec @returns {Promise<Record<string, string | boolean> | null>}
 */
export function ask({ title, body, fields = [], action, danger = false, check }) {
  return new Promise((resolve) => {
    /** @type {Record<string, string | boolean> | null} */
    let answer = null;
    const rows = fields.map(fieldOf);
    const error = h("p.desk-field-error", { role: "alert", hidden: true });
    const submit = () => {
      const values = Object.fromEntries(rows.map(({ name, input }) => [name, answerOf(input)]));
      error.textContent = check?.(values) ?? "";
      error.hidden = !error.textContent;
      if (error.textContent) return;
      answer = values;
      close();
    };
    const cancel = h("button.desk-btn", { type: "button" }, t("dialog.cancel"));
    const does = h(
      `button.desk-btn.${danger ? "desk-btn-danger" : "desk-btn-primary"}`,
      { type: "button", onClick: submit },
      action,
    );
    const { element, close } = openDialog({
      title,
      body: [...(body ? [body] : []), ...rows.map(({ row }) => row), error],
      actions: [cancel, does],
      closed: () => resolve(answer),
    });
    cancel.addEventListener("click", close);
    // Enter in a field of several lines is a line; with Cmd or Ctrl it sends the form.
    element.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
      if (event.target instanceof HTMLTextAreaElement && !danger) submit();
    });
  });
}

/** @param {HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement} input */
const answerOf = (input) =>
  input instanceof HTMLInputElement && input.type === "checkbox"
    ? input.checked
    : input.value.trim();

/** A field with its name: the row, and the control that has its value. @param {Field} field */
function fieldOf({ name, label, kind = "text", value, placeholder = "", options, hint, mono }) {
  const id = `f-${name}`;
  if (kind === "check") {
    const input = h("input.desk-check", { type: "checkbox", id, checked: value === true });
    const said = h("span", null, label, hint ? h("small.desk-choice-desc", null, hint) : null);
    return {
      name,
      input: /** @type {HTMLInputElement} */ (input),
      row: h("label.desk-choice", { for: id }, input, said),
    };
  }
  const input = /** @type {HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement} */ (
    kind === "select"
      ? h(
          "select.desk-field",
          { id },
          ...(options ?? []).map((o) =>
            h("option", { value: o.value, selected: o.value === value }, o.label),
          ),
        )
      : kind === "textarea"
        ? h("textarea.desk-field", { id, rows: 4, placeholder })
        : h("input.desk-field", {
            id,
            type: "text",
            placeholder,
            spellcheck: "false",
            autocomplete: "off",
          })
  );
  if (mono) input.classList.add("is-mono");
  if (kind !== "select") input.value = String(value ?? "");
  return {
    name,
    input,
    row: h(
      "label.desk-form-field",
      { for: id },
      h("span", null, label),
      input,
      hint ? h("small.desk-hint", null, hint) : null,
    ),
  };
}

/**
 * A context menu at a point; picking an entry runs it. Arrow keys move, Enter picks, Escape closes.
 * @param {HTMLElement} layer @param {{ x: number, y: number }} at @param {MenuItem[]} items
 */
export function menu(layer, at, items) {
  closeMenus(layer);
  const root = list(items);
  layer.append(root);
  const { innerWidth, innerHeight } = window;
  const box = root.getBoundingClientRect();
  root.style.left = `${Math.min(at.x, innerWidth - box.width - 8)}px`;
  root.style.top = `${Math.min(at.y, innerHeight - box.height - 8)}px`;
  const close = () => {
    closeMenus(layer);
    document.removeEventListener("mousedown", outside, true);
    document.removeEventListener("keydown", onKey, true);
  };
  const outside = (/** @type {MouseEvent} */ e) => {
    if (!(/** @type {Element} */ (e.target).closest(".ctx-menu"))) close();
  };
  const onKey = (/** @type {KeyboardEvent} */ e) => {
    const entries = /** @type {HTMLElement[]} */ ([
      ...root.querySelectorAll(":scope > .ctx-item:not([disabled])"),
    ]);
    const at = entries.indexOf(/** @type {HTMLElement} */ (document.activeElement));
    if (e.key === "Escape") close();
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next =
        entries[(at + (e.key === "ArrowDown" ? 1 : entries.length - 1)) % entries.length];
      next?.focus();
    } else return;
    e.stopPropagation();
  };
  document.addEventListener("mousedown", outside, true);
  document.addEventListener("keydown", onKey, true);
  /** @type {HTMLElement | null} */ (root.querySelector(".ctx-item:not([disabled])"))?.focus();

  /** @param {MenuItem[]} entries @returns {HTMLElement} */
  function list(entries) {
    return h(
      "div.desk-menu.ctx-menu",
      { role: "menu" },
      ...entries.map((item) => {
        if (item === "-") return h("div.ctx-sep", { role: "separator" });
        const button = h(
          "button.desk-row.ctx-item",
          {
            type: "button",
            role: "menuitem",
            disabled: item.disabled,
            class: item.danger ? "is-danger" : "",
            onClick: () => {
              if (item.items) return;
              close();
              item.run?.();
            },
          },
          item.icon ? icon(item.icon, 15) : h("span.ctx-blank"),
          h("span.ctx-label", null, item.label),
          item.hint ? h("span.ctx-hint", null, item.hint) : null,
          item.items ? icon("chevronRight", 13) : null,
        );
        if (!item.items) return button;
        const sub = list(item.items);
        sub.classList.add("ctx-sub");
        return h("div.ctx-parent", null, button, sub);
      }),
    );
  }
  return close;
}

export function closeMenus(/** @type {HTMLElement} */ layer) {
  for (const el of layer.querySelectorAll(".ctx-menu")) el.remove();
}
