// The page's words: the static page's by its message keys, and, when the language changes, those of
// everything on it, so an open form, panel or menu is worded again in place and keeps what it holds.
import { again, onLanguage, t } from "./index.js";

const ATTRIBUTES = ["alt", "aria-description", "aria-label", "label", "placeholder", "title"];
const rendered = new WeakMap();

/** @param {Document} document */
export function renderStaticMessages(document) {
  for (const attr of ["", ...ATTRIBUTES]) {
    const marker = attr ? `data-message-${attr}` : "data-message";
    for (const node of document.querySelectorAll(`[${marker}]`)) {
      const key = node.getAttribute(marker);
      if (!key) continue;
      const last = rendered.get(node) ?? new Map();
      const current = attr ? node.getAttribute(attr) : node.textContent;
      if (last.has(attr) && last.get(attr) !== current) continue;
      const text = t(key);
      if (attr) node.setAttribute(attr, text);
      else node.textContent = text;
      last.set(attr, text);
      rendered.set(node, last);
    }
  }
}

/** What is the person's or the server's, whatever it reads like: never worded again. */
const THEIRS =
  "script, style, pre, code, textarea, td, [role=gridcell], :is(#tree, .plan) [role=treeitem], [contenteditable], [translate=no]";

/** A text in the language in force, the spaces around it kept; undefined when no message said it. */
function reworded(/** @type {string} */ text) {
  const whole = again(text);
  if (whole !== undefined) return whole;
  const core = text.trim();
  const said = again(core);
  return said === undefined ? undefined : text.replace(core, () => said);
}

/** Say again, in the language in force, the messages on the page (its data and SQL stay). */
export function sayAgain(/** @type {Document} */ document) {
  const walk = (/** @type {Element} */ element) => {
    if (element.matches(THEIRS)) return;
    for (const attr of ATTRIBUTES) {
      const text = element.getAttribute(attr);
      const said = text ? reworded(text) : undefined;
      if (said !== undefined) element.setAttribute(attr, said);
    }
    for (const node of element.childNodes) {
      if (node.nodeType === 1) walk(/** @type {Element} */ (node));
      else if (node.nodeType === 3 && node.nodeValue) {
        const said = reworded(node.nodeValue);
        if (said !== undefined) node.nodeValue = said;
      }
    }
  };
  walk(document.documentElement);
  for (const words of document.querySelectorAll(".cm-placeholder > span")) walk(words);
}

/**
 * At each change of language: `redraw` draws what the app's own state draws, then the rest is worded
 * in place, so the editor's text, a result and a form stay as they are.
 * @param {Document} document @param {() => void} redraw
 */
export const followLanguage = (document, redraw) =>
  onLanguage(() => {
    redraw();
    renderStaticMessages(document);
    sayAgain(document);
  });
