/**
 * An app's status line (`.desk-status-line` in errors.css, docs/design/errors.md): the one line at its
 * foot that says how the last thing went. A sentence is plain text. A failure is the kit's panel in
 * one text, with its Details and a button that puts it away.
 */
import { productText } from "../product-name";
import { type ErrorPanel, showError } from "./panel";

/** What a status line says: a sentence, a failure, or nothing. */
export type Status = string | Node | ErrorPanel | null | undefined;

/** The panel of each line that shows a failure: the same one again changes nothing in it. */
const panels = new WeakMap<HTMLElement, HTMLElement>();

/** Whether `said` is a failure's panel, not a sentence. */
const isPanel = (said: Status): said is ErrorPanel =>
  typeof said === "object" && said !== null && !("nodeType" in said);

/**
 * Says `said` in `line`, an element with `role="status"` that the page has from the start. While it
 * holds a failure the line itself is not read out: the panel in it is, as an alert.
 */
export function showStatus(line: HTMLElement, said: Status): void {
  if (!isPanel(said)) {
    const text = typeof said === "string" ? productText(said, line.ownerDocument) : said;
    if (!panels.has(line) && typeof text === "string" && line.textContent === text) return;
    panels.delete(line);
    line.removeAttribute("aria-live");
    line.replaceChildren(...(text ? [text] : []));
    return;
  }
  let panel = panels.get(line);
  if (panel?.parentNode !== line) {
    panel = line.ownerDocument.createElement("div");
    panels.set(line, panel);
    line.setAttribute("aria-live", "off");
    line.replaceChildren(panel);
  }
  showError(panel, { look: "compact", dismiss: () => showStatus(line, null), ...said });
}
