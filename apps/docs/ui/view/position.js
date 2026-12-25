// Where the person is in the open document, as the agent's commands answer it: the page at the top of
// the view with its text and its heading, and the text selected in the pages.
import { whereIn } from "./place.js";

/**
 * @param {{ doc: Document, desk: HTMLElement, sheet: HTMLElement, zoom: number, active: boolean }} view
 * @returns {import("./view.js").DocPosition}
 */
export function positionIn({ doc, desk, sheet, zoom, active }) {
  const at = active ? whereIn(desk, sheet) : null;
  const edge = desk.getBoundingClientRect().top;
  const page = at && sheet.children[at.page];
  const heading =
    page &&
    [...page.querySelectorAll("[id^=docs-h]")].find((el) => {
      const box = el.getBoundingClientRect();
      return box.bottom >= edge && box.top < edge + desk.clientHeight;
    });
  const chosen = doc.getSelection();
  const selection =
    chosen && sheet.contains(chosen.anchorNode) && sheet.contains(chosen.focusNode)
      ? chosen.toString().slice(0, 20000)
      : "";
  return {
    page: at ? at.page + 1 : null,
    pageText: Array.from(
      page?.querySelector(".page-body")?.children ?? [],
      (block) => block.textContent ?? "",
    )
      .join("\n")
      .slice(0, 12000),
    heading: heading?.textContent?.replace(/\s+/g, " ").trim().slice(0, 160) ?? null,
    selection,
    zoom,
  };
}
