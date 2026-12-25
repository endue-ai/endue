// Pop-up menus drawn by the studio itself: a list of actions under a button or at the pointer (arrows,
// Enter and Escape work). And what it asks, in the design system's dialog (ADR 0956): a form that
// answers with the button pressed, one line of text, and a yes or no.

import { confirmDialog, openDialog } from "@endue-ai/ui";
import { button, h, icon } from "./dom.js";
import { t } from "./words.js";

/**
 * @typedef {{ label: string, icon?: import("./dom.js").IconName, hint?: string, danger?: boolean,
 *   disabled?: boolean, checked?: boolean, run(): void, className?: string } | "-" |
 *   { heading: string }} Item
 */

/** @type {HTMLElement | null} */
let openMenu = null;
/** @type {(() => void) | null} */
let closeOpen = null;

export function closeMenus() {
  closeOpen?.();
}

/**
 * Show a menu at a point or under an element.
 * @param {Item[]} items @param {{ x: number, y: number } | Element} at @param {{ width?: number, className?: string }} [options]
 */
export function showMenu(items, at, options = {}) {
  closeMenus();
  const rows = /** @type {HTMLElement[]} */ ([]);
  const menu = h(`div.as-menu${options.className ? `.${options.className}` : ""}`, {
    role: "menu",
  });
  for (const item of items) {
    if (item === "-") menu.append(h("div.as-menu-sep", { role: "separator" }));
    else if ("heading" in item) menu.append(h("div.as-menu-heading", null, item.heading));
    else {
      const row = h(
        `button.menu-item.as-menu-item${item.danger ? ".is-danger" : ""}`,
        {
          class: item.className,
          type: "button",
          role: "menuitem",
          disabled: item.disabled,
          onClick: () => {
            closeMenus();
            item.run();
          },
        },
        item.checked !== undefined
          ? h("span.as-menu-check", null, item.checked ? icon("check", 14) : null)
          : null,
        item.icon ? icon(item.icon, 15) : null,
        h("span.as-menu-label", null, item.label),
        item.hint ? h("span.as-menu-hint", null, item.hint) : null,
      );
      rows.push(row);
      menu.append(row);
    }
  }
  if (options.width) menu.style.minWidth = `${options.width}px`;
  document.body.append(menu);
  const rect =
    at instanceof Element
      ? at.getBoundingClientRect()
      : { left: at.x, bottom: at.y, top: at.y, right: at.x };
  const box = menu.getBoundingClientRect();
  const left = Math.max(6, Math.min(innerWidth - box.width - 6, rect.left));
  const below = rect.bottom + 4;
  const top = below + box.height > innerHeight - 6 ? Math.max(6, rect.top - box.height - 4) : below;
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  openMenu = menu;
  let index = -1;
  const focus = (/** @type {number} */ i) => {
    const usable = rows.filter((r) => !(/** @type {HTMLButtonElement} */ (r).disabled));
    if (!usable.length) return;
    index = (i + usable.length) % usable.length;
    usable[index]?.focus();
  };
  const key = (/** @type {KeyboardEvent} */ event) => {
    if (event.key === "Escape") closeMenus();
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      focus(index + (event.key === "ArrowDown" ? 1 : -1));
    }
  };
  const away = (/** @type {MouseEvent} */ event) => {
    if (!menu.contains(/** @type {Node} */ (event.target))) closeMenus();
  };
  setTimeout(() => {
    document.addEventListener("mousedown", away, true);
    document.addEventListener("keydown", key, true);
  }, 0);
  closeOpen = () => {
    document.removeEventListener("mousedown", away, true);
    document.removeEventListener("keydown", key, true);
    menu.remove();
    if (openMenu === menu) {
      openMenu = null;
      closeOpen = null;
    }
  };
  return menu;
}

/**
 * A dialog that answers with what the pressed button says, or undefined when it is dismissed.
 * @template T
 * @param {{ title: string, hint?: string, body: HTMLElement | HTMLElement[], wide?: boolean, actions: { label: string, kind?: string, value: () => T }[] }} spec
 * @returns {Promise<T | undefined>}
 */
export function dialog({ title, hint, body, wide = false, actions }) {
  return new Promise((resolve) => {
    /** @type {T | undefined} */
    let answer;
    const { close } = openDialog({
      title,
      ...(hint ? { hint } : {}),
      body,
      wide,
      actions: actions.map(({ label, kind = "", value }) => {
        const onClick = () => {
          answer = value();
          close();
        };
        return button({ label, kind, onClick });
      }),
      closed: () => resolve(answer),
    });
  });
}

/** Ask for one line of text. @param {string} title @param {string} label @param {string} [value] @param {string} [action] */
export async function ask(title, label, value = "", action = t("dialog.save")) {
  const input = /** @type {HTMLInputElement} */ (h("input.desk-field", { type: "text", value }));
  const answer = await dialog({
    title,
    body: h("label.desk-form-field", null, h("span", null, label), input),
    actions: [
      { label: t("dialog.cancel"), value: () => undefined },
      { label: action, kind: "desk-btn-primary", value: () => input.value.trim() },
    ],
  });
  return answer || undefined;
}

/** Ask before something is taken away. @param {string} title @param {string} action @param {string} [body] what goes and what stays */
export const confirm = (title, action, body) =>
  confirmDialog({ title, action, danger: true, ...(body ? { body } : {}) });
