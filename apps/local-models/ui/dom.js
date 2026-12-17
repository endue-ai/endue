// A few lines of DOM building: h() makes an element from a tag, attributes and children, icon() a
// <desk-icon> of the desk's set (icons.js names it). Every view is drawn with these; nothing a model
// or server wrote is ever put in as HTML.
import { ICONS } from "./icons.js";
import { dateOf, t } from "./say.js";

/**
 * @typedef {string | number | Node | null | undefined | false} Child
 * @typedef {keyof typeof ICONS} IconName
 */

/**
 * @param {string} tag `div`, `button.desk-btn.lm-x`, `span#id`
 * @param {Record<string, unknown> | null} [attrs]
 * @param {...(Child | Child[])} children
 * @returns {HTMLElement}
 */
export function h(tag, attrs, ...children) {
  const [name = "div", ...rest] = tag.split(/(?=[.#])/);
  const el = document.createElement(name);
  for (const part of rest) {
    if (part.startsWith(".")) el.classList.add(part.slice(1));
    else if (part.startsWith("#")) el.id = part.slice(1);
  }
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on") && typeof value === "function")
      el.addEventListener(key.slice(2).toLowerCase(), /** @type {EventListener} */ (value));
    else if (key === "class") {
      for (const cls of String(value).split(/\s+/)) if (cls) el.classList.add(cls);
    } else if (key === "dataset" && typeof value === "object") {
      for (const [k, v] of Object.entries(/** @type {Record<string, unknown>} */ (value)))
        if (v !== undefined && v !== null && v !== false) el.dataset[k] = String(v);
    } else if (key === "style" && typeof value === "object") {
      for (const [prop, v] of Object.entries(/** @type {Record<string, string>} */ (value)))
        el.style.setProperty(prop, v);
    } else if (key === "value" && "value" in el)
      /** @type {HTMLInputElement} */ (el).value = String(value);
    else if (key === "checked" && "checked" in el)
      /** @type {HTMLInputElement} */ (el).checked = value === true;
    else if (value === true) el.setAttribute(key, "");
    else el.setAttribute(key, String(value));
  }
  append(el, children);
  return el;
}

/** @param {Element} el @param {(Child | Child[])[]} children */
export function append(el, children) {
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(typeof child === "object" ? child : document.createTextNode(String(child)));
  }
}

/**
 * Draw again and keep the focus on the element that has it, when it is still there after.
 * @param {() => void} draw
 */
export function keepFocus(draw) {
  const focused = document.activeElement;
  draw();
  if (focused instanceof HTMLElement && focused.isConnected && focused !== document.activeElement)
    focused.focus({ preventScroll: true });
}

/** Replace an element's children. @param {Element} el @param {...(Child | Child[])} children */
export function fill(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

/**
 * An icon of the desk's set, in the colour of the text around it; `size` is what its control gives
 * it (12, 14, 16 or 20). @param {IconName} name @param {string} [cls] @param {12 | 14 | 16 | 20} [size]
 */
export function icon(name, cls = "", size = 16) {
  const el = document.createElement("desk-icon");
  el.setAttribute("name", ICONS[name] ?? "sparkle");
  el.setAttribute("size", String(size));
  el.setAttribute("aria-hidden", "true");
  el.setAttribute("class", `lm-icon ${cls}`.trim());
  return el;
}

/**
 * A quiet icon button with a tooltip and an accessible name; a small one (a chip's, a message's) gives
 * its icon 12 or 14.
 * @param {IconName} name @param {string} label @param {(e: MouseEvent) => void} onClick @param {Record<string, unknown>} [attrs] @param {12 | 14 | 16 | 20} [size]
 */
export function iconButton(name, label, onClick, attrs = {}, size = 16) {
  return h(
    "button.desk-icon-btn.lm-icon-btn",
    { type: "button", title: label, "aria-label": label, onClick, ...attrs },
    icon(name, "", size),
  );
}

/** Name an element for the eye (its tooltip) and for a screen reader again. @param {Element} el @param {string} label */
export function relabel(el, label) {
  el.setAttribute("title", shortcut(label));
  el.setAttribute("aria-label", shortcut(label));
}

/** Copy text to the clipboard; false when the page may not. @param {string} text */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = h("textarea", { "aria-hidden": "true", class: "lm-offscreen" }); // ds: own
    /** @type {HTMLTextAreaElement} */ (area).value = text;
    document.body.append(area);
    /** @type {HTMLTextAreaElement} */ (area).select();
    const ok = document.execCommand?.("copy") ?? false;
    area.remove();
    return ok;
  }
}

/** "3 minutes ago", "Yesterday", a date. @param {number} at @param {number} [now] */
export function ago(at, now = Date.now()) {
  const s = Math.round((now - at) / 1000);
  if (s < 45) return t("ago.now");
  if (s < 3600) return t("ago.minutes", { count: Math.round(s / 60) });
  if (s < 86400) return t("ago.hours", { count: Math.round(s / 3600) });
  if (s < 172800) return t("ago.yesterday");
  return dateOf(at, { month: "short", day: "numeric" });
}

/**
 * A shortcut hint in this computer's keys: the catalogs write Mod+, which is ⌘ on a Mac (with ⇧ for
 * Shift) and Ctrl+ elsewhere. A text without Mod+ comes back as it is.
 * @param {string} text
 * @param {string} [platform] navigator.platform
 */
export function shortcut(text, platform = globalThis.navigator?.platform ?? "") {
  if (!text.includes("Mod+")) return text;
  if (!/^(Mac|iPhone|iPad)/.test(platform)) return text.replaceAll("Mod+", "Ctrl+");
  return text.replaceAll("Mod+Shift+", "⇧⌘").replaceAll("Mod+", "⌘");
}
