// What the renderers share: an element with attributes and children, a failure as a part of the page,
// and how a script's run ended.

import { combobox, errorPanel } from "@endue-ai/ui";

/**
 * @param {Document} doc
 * @param {string} tag
 * @param {Record<string, string | boolean | undefined>} [attrs] `class` sets the class list.
 * @param {...(Node | string | undefined)} children
 */
export function el(doc, tag, attrs = {}, ...children) {
  const node = doc.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    if (name === "class") node.className = String(value);
    else node.setAttribute(name, value === true ? "" : value);
  }
  for (const child of children) {
    if (child === undefined) continue;
    node.append(typeof child === "string" ? doc.createTextNode(child) : child);
  }
  return node;
}

/** An icon of the desk's set. @param {Document} doc @param {string} name @param {"12" | "16"} [size] */
export const icon = (doc, name, size = "16") => el(doc, "desk-icon", { name, size });

/**
 * Give a field that stands in its place a list of `values`; one of none stays a plain field.
 * @param {HTMLInputElement} input
 * @param {readonly string[]} [values]
 */
export function offer(input, values = []) {
  if (values.length > 0) combobox(input, { options: values.map((value) => ({ value })) });
}

/**
 * A failure in the desk's panel, as the part `name` of its page (`data-part`).
 * @param {Document} doc
 * @param {string} name
 * @param {import("@endue-ai/ui").ErrorPanel} failure
 */
export function failedPart(doc, name, failure) {
  const panel = errorPanel(doc, failure);
  panel.dataset.part = name;
  return panel;
}

/**
 * How a script's run ended: a failure as the desk's panel says it, else a note.
 * @param {Document} doc
 * @param {{ status: string, message: string }} run
 */
export function runResult(doc, run) {
  if (run.status === "failed") return failedPart(doc, "result", { text: run.message });
  return el(
    doc,
    "div",
    { class: "desk-callout", role: "status", "data-part": "result", "data-tone": "info" },
    el(doc, "p", {}, run.message),
  );
}
