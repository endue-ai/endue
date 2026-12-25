// What floats over the page: dialogs (one at a time), confirmations for what cannot be undone and
// toasts, all three the design system's (ADR 0956), and menus at the pointer or under a button.

import { confirmDialog, openDialog, toast as showToast } from "@endue-ai/ui";
import { h, icon } from "./dom.js";
import { t } from "./words.js";

/**
 * @typedef {import("./dom.js").IconName} IconName
 * @typedef {{ label: string, icon?: IconName, danger?: boolean, disabled?: boolean, hint?: string,
 *   run?: () => void } | "-"} MenuItem
 * @typedef {{ title: string, subtitle?: string, body: HTMLElement | HTMLElement[], wide?: boolean,
 *   actions?: HTMLElement[], onClose?: () => void }} DialogSpec
 */

export function createOverlay(/** @type {Document} */ doc) {
  const layer = h("div.layer");
  doc.body.append(layer);
  /** @type {(() => void) | null} */
  let closeTop = null;

  /** A modal dialog; the returned close() removes it. @param {DialogSpec} spec */
  const dialog = ({ title, subtitle, body, wide = false, actions = [], onClose }) => {
    closeTop?.();
    const opened = openDialog({
      title,
      ...(subtitle ? { hint: subtitle } : {}),
      body,
      actions,
      wide,
      closed: () => {
        if (closeTop === opened.close) closeTop = null;
        onClose?.();
      },
    });
    closeTop = opened.close;
    return opened;
  };

  /**
   * A menu at a point or under an element; resolves when it closes.
   * @param {MenuItem[]} items @param {{ x: number, y: number } | HTMLElement} at
   */
  const menu = (items, at) => {
    closeTop?.();
    const list = h("div.desk-menu.menu", { role: "menu" });
    const close = () => {
      catcher.remove();
      if (closeTop === close) closeTop = null;
    };
    for (const item of items) {
      if (item === "-") {
        list.append(h("div.menu-sep", { role: "separator" }));
        continue;
      }
      list.append(
        h(
          `button.desk-btn.desk-btn-quiet.menu-item${item.danger ? ".danger" : ""}`,
          {
            type: "button",
            role: "menuitem",
            disabled: item.disabled,
            onClick: () => {
              close();
              item.run?.();
            },
          },
          item.icon ? icon(item.icon) : h("span.menu-gap"),
          h("span.menu-label", null, item.label),
          item.hint ? h("kbd", null, item.hint) : null,
        ),
      );
    }
    const catcher = h(
      "div.menu-catcher",
      {
        onMousedown: (/** @type {MouseEvent} */ e) => {
          if (e.target === catcher) close();
        },
        onContextmenu: (/** @type {MouseEvent} */ e) => {
          e.preventDefault();
          close();
        },
      },
      list,
    );
    layer.append(catcher);
    const rect =
      at instanceof HTMLElement
        ? at.getBoundingClientRect()
        : { left: at.x, bottom: at.y, right: at.x, top: at.y };
    const box = list.getBoundingClientRect();
    const vw = doc.documentElement.clientWidth;
    const vh = doc.documentElement.clientHeight;
    let left = at instanceof HTMLElement ? rect.right - box.width : rect.left;
    let top = rect.bottom + 4;
    if (left + box.width > vw - 8) left = vw - box.width - 8;
    if (top + box.height > vh - 8) top = Math.max(8, rect.top - box.height - 4);
    list.style.left = `${Math.max(8, left)}px`;
    list.style.top = `${top}px`;
    list.addEventListener("keydown", (event) => {
      const buttons = /** @type {HTMLElement[]} */ ([
        ...list.querySelectorAll("button:not([disabled])"),
      ]);
      const at = buttons.indexOf(/** @type {HTMLElement} */ (doc.activeElement));
      if (event.key === "Escape") close();
      else if (event.key === "ArrowDown") buttons[(at + 1) % buttons.length]?.focus();
      else if (event.key === "ArrowUp")
        buttons[(at - 1 + buttons.length) % buttons.length]?.focus();
      else return;
      event.preventDefault();
    });
    /** @type {HTMLElement | null} */ (list.querySelector("button:not([disabled])"))?.focus();
    closeTop = close;
  };

  /**
   * Ask before doing what cannot be undone; resolves true when the person agrees. It stands over an
   * open dialog, so a no goes back to it.
   * @param {{ title: string, text: string, ok: string, danger?: boolean, detail?: HTMLElement }} spec
   */
  const confirm = ({ title, text, ok, danger = false, detail }) =>
    confirmDialog({ title, body: detail ? [text, detail] : text, action: ok, danger });

  /** @param {string} text @param {"info" | "success" | "danger"} kind */
  const toast = (text, kind = "info") => {
    const tone = kind === "danger" ? "error" : kind;
    showToast(text, tone === "info" ? {} : { tone });
  };

  return {
    dialog,
    menu,
    confirm,
    toast,
    open: () => closeTop !== null || doc.querySelector("dialog[open]") !== null,
    close: () => closeTop?.(),
  };
}

/** @typedef {ReturnType<typeof createOverlay>} Overlay */
