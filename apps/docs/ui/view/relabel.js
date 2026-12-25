// What the pages say in words (a page's label, a note mark, a picture that cannot be shown), said
// again in the desk's new language without drawing a page again.
import { missingText } from "../said.js";

/**
 * @param {ParentNode} root
 * @param {import("@endue-ai/app-sdk").AppMessages["t"]} t
 */
export function relabelPages(root, t) {
  for (const page of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll("[data-page]")))
    page.setAttribute(
      "aria-label",
      t("page.label", { page: Number(page.dataset.page), pages: Number(page.dataset.pages) }),
    );
  for (const ref of root.querySelectorAll(".noteref"))
    ref.setAttribute("aria-label", t("note.label", { label: ref.textContent ?? "" }));
  for (const img of /** @type {NodeListOf<HTMLImageElement>} */ (
    root.querySelectorAll("img[data-plain]")
  ))
    img.alt = t("image.picture");
  for (const box of /** @type {NodeListOf<HTMLElement>} */ (
    root.querySelectorAll(".image-missing[data-what]")
  )) {
    const { alt = "", what = "", kind = "" } = box.dataset;
    const words = missingText(t, { alt, what, kind });
    box.setAttribute("aria-label", words);
    box.textContent = words;
  }
}
