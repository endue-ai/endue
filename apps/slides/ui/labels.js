// The page's fixed words: each element with data-t gets its text, each with data-label its aria-label,
// in the desk's language. The caller draws them again when the language changes.

/**
 * @param {Document} doc
 * @param {import("@endue-ai/app-sdk").AppMessages["t"]} t
 */
export function writeLabels(doc, t) {
  doc.title = t("title");
  for (const el of doc.querySelectorAll("[data-t]"))
    el.textContent = t(/** @type {HTMLElement} */ (el).dataset.t ?? "");
  for (const el of doc.querySelectorAll("[data-label]"))
    el.setAttribute("aria-label", t(/** @type {HTMLElement} */ (el).dataset.label ?? ""));
  doc.getElementById("stage")?.setAttribute("aria-roledescription", t("stage.role"));
}
