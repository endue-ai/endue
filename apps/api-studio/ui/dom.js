// A few lines of DOM building: h() makes an element from a tag, attributes and children; icon() an
// inline SVG from icons.js. Every view is drawn with these, never innerHTML of what a server said.

import { ICONS } from "./icons.js";
import { t } from "./words.js";

/**
 * @typedef {string | number | Node | null | undefined | false} Child
 * @typedef {keyof typeof ICONS} IconName
 */

/**
 * @param {string} tag `div`, `button.desk-btn.quiet`, `span#id`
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
    if (key.startsWith("on") && typeof value === "function") {
      el.addEventListener(key.slice(2).toLowerCase(), /** @type {EventListener} */ (value));
    } else if (key === "class") {
      for (const cls of String(value).split(/\s+/)) if (cls) el.classList.add(cls);
    } else if (key === "dataset" && typeof value === "object") {
      Object.assign(el.dataset, value);
    } else if (key === "style" && typeof value === "object") {
      for (const [prop, v] of Object.entries(/** @type {Record<string, string>} */ (value)))
        el.style.setProperty(prop, v);
    } else if (key === "value" && "value" in el) {
      /** @type {HTMLInputElement} */ (el).value = String(value);
    } else if (key === "checked" && "checked" in el) {
      /** @type {HTMLInputElement} */ (el).checked = value === true;
    } else if (value === true) el.setAttribute(key, "");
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

const SVG = "http://www.w3.org/2000/svg";

/** An SVG element with attributes. @param {string} tag @param {Record<string, string | number>} [attrs] */
export function svg(tag, attrs = {}) {
  const el = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}

/** One of the studio's icons, 16 px by default, drawn in the text's colour. */
export function icon(/** @type {IconName} */ name, size = 16) {
  const el = svg("svg", {
    viewBox: "0 0 24 24",
    width: size,
    height: size,
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 1.8,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
    class: "icon",
  });
  for (const d of ICONS[name] ?? []) el.append(svg("path", { d }));
  return el;
}

/** Replace an element's children. @param {Element} el @param {...(Child | Child[])} children */
export function fill(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

/**
 * A button of the design system's kit with an icon and a label; with `hideLabel` an icon button
 * whose label is its accessible name and tooltip.
 * @param {{ label: string, icon?: IconName, kind?: string, title?: string, disabled?: boolean,
 *   hideLabel?: boolean, onClick?: (event: MouseEvent) => void, attrs?: Record<string, unknown> }} spec
 */
export function button(spec) {
  const cls = spec.hideLabel ? "desk-icon-btn" : "desk-btn";
  return h(
    `button.${cls}${spec.kind ? `.${spec.kind.split(" ").join(".")}` : ""}`,
    {
      type: "button",
      title: spec.title ?? spec.label,
      "aria-label": spec.hideLabel ? spec.label : undefined,
      disabled: spec.disabled,
      onClick: spec.onClick,
      ...(spec.attrs ?? {}),
    },
    spec.icon ? icon(spec.icon) : null,
    spec.hideLabel ? null : h("span.label", null, spec.label),
  );
}

/**
 * A message with elements in it: each {name} of its text is what `parts` gives for it.
 * @param {string} id @param {Record<string, Child | Child[]>} parts @returns {Child[]}
 */
export function phrase(id, parts) {
  return t(id)
    .split(/\{(\w+)\}/)
    .flatMap((piece, i) => (i % 2 ? parts[piece] : piece));
}

/** A small pill of text (a state, a tag, a count). */
export function pill(/** @type {string} */ text, kind = "") {
  return h(`span.pill${kind ? `.${kind}` : ""}`, null, text);
}

/** A method's coloured badge. @param {string} method @param {string} cls the method's class */
export function methodBadge(method, cls) {
  return h(
    `span.method.m-${cls}`,
    { title: method },
    method === "DELETE" ? "DEL" : method === "OPTIONS" ? "OPT" : method,
  );
}

/** Keyboard shortcut text for this platform: Mod is ⌘ on a Mac, Ctrl elsewhere. @param {string} keys */
export function keys(keys) {
  const mac = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? "");
  return keys
    .replace(/Mod/g, mac ? "⌘" : "Ctrl")
    .replace(/Alt/g, mac ? "⌥" : "Alt")
    .replace(/Shift/g, mac ? "⇧" : "Shift")
    .replace(/Enter/g, "↵")
    .replace(/\+/g, mac ? "" : "+");
}

/** Copy text to the clipboard; resolves false when the page may not. @param {string} text */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = h("textarea.desk-field", { style: { position: "fixed", opacity: "0" } }); // ds: own
    /** @type {HTMLTextAreaElement} */ (area).value = text;
    document.body.append(area);
    /** @type {HTMLTextAreaElement} */ (area).select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}
