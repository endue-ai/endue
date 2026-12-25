// What a drawn slide says in words (a picture that cannot be drawn, a link to a slide), said again in
// the desk's new language without drawing the slide again.
import { placeholderText } from "../said.js";
import { slideOf } from "./links.js";

/**
 * @param {ParentNode} root
 * @param {import("@endue-ai/app-sdk").AppMessages["t"]} t
 */
export function relabelSlides(root, t) {
  for (const el of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll("[data-what]"))) {
    const words = placeholderText(t, {
      label: el.dataset.label ?? "",
      what: el.dataset.what ?? "",
    });
    if (el.tagName === "IMG") /** @type {HTMLImageElement} */ (el).alt = words;
    else el.textContent = words;
  }
  for (const el of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll("[data-link]"))) {
    const slide = slideOf(el.dataset.link ?? "");
    if (slide !== null) el.title = t("link.slide", { slide: slide + 1 });
  }
}
