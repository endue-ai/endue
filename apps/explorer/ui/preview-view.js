// DOM for the quick preview. File text is always textContent, including HTML and source files.
import { errorPanel } from "@endue-ai/ui";
import { sizeOf } from "./size.js";
import { statusOf, t } from "./words.js";

/** @param {Document} doc
 * @param {{ open(path: string): unknown, close(): unknown }} actions
 */
export function previewView(doc, actions) {
  const root = /** @type {HTMLElement} */ (doc.getElementById("preview"));
  const title = /** @type {HTMLElement} */ (doc.getElementById("preview-title"));
  const detail = /** @type {HTMLElement} */ (doc.getElementById("preview-detail"));
  const content = /** @type {HTMLElement} */ (doc.getElementById("preview-content"));
  let path = "";
  /** @type {import("./preview.js").Preview | null} */
  let latest = null;
  /** Counts renders, so an image decoded after the preview moved on is dropped. */
  let shown = 0;
  doc.getElementById("preview-open")?.addEventListener("click", () => actions.open(path));
  doc.getElementById("preview-close")?.addEventListener("click", () => actions.close());
  /** The line under the title: the kind of file, its size and its path. */
  const detailOf = (/** @type {import("./preview.js").Preview} */ model) => {
    const format = model.name.includes(".")
      ? model.name.split(".").at(-1)?.toUpperCase()
      : t("preview.file");
    return `${format} · ${model.size === undefined ? "" : `${sizeOf(model.size)} · `}${model.path}`;
  };
  /** A panel in one text, as the preview has little room. */
  const failure = (/** @type {import("@endue-ai/ui").ErrorPanel} */ panel) =>
    content.replaceChildren(errorPanel(doc, { look: "compact", ...panel }));
  /** What an image's place holds until it is on the page. @type {() => void} */
  let waiting = () => {};
  const render = (/** @type {import("./preview.js").Preview | null} */ model) => {
    const ticket = ++shown;
    latest = model;
    root.hidden = model === null;
    doc.getElementById("toggle-preview")?.setAttribute("aria-expanded", String(model !== null));
    content.replaceChildren();
    if (!model) return;
    path = model.path;
    title.textContent = model.name;
    detail.textContent = detailOf(model);
    root.setAttribute("aria-busy", String(model.kind === "loading"));
    if (model.kind === "image" && model.url) {
      const img = doc.createElement("img");
      img.decoding = "async";
      img.alt = model.name;
      img.src = model.url;
      // Decoded whole before it goes on the page, where the engine can decode off this thread, so
      // a large image is neither decoded part by part as it loads nor in the frame's next paint.
      const failed = () => {
        if (ticket !== shown) return;
        waiting = () => failure({ text: t("preview.imageFailed"), tone: "warning" });
        waiting();
      };
      const decoded = typeof img.decode === "function" ? img.decode() : Promise.resolve();
      waiting = () => {
        content.textContent = t("preview.loading");
      };
      waiting();
      decoded.then(() => {
        if (ticket === shown) content.replaceChildren(img);
      }, failed);
    } else if (model.kind === "text") {
      if (model.truncated) {
        const note = doc.createElement("p");
        note.textContent = t("preview.truncated");
        content.append(note);
      }
      const pre = doc.createElement("pre");
      pre.textContent = model.text ?? "";
      content.append(pre);
    } else if (model.kind === "loading") content.textContent = t("preview.loading");
    else {
      const said = statusOf(model.reason ?? t("preview.openViewer"));
      if (typeof said === "string") content.textContent = said;
      else failure({ ...said, retry: model.retry });
    }
  };
  return {
    render,
    active: () => !root.hidden,
    /** The language changed: the preview in the new one, text and image as they are. */
    reword() {
      if (latest?.kind === "text") {
        detail.textContent = detailOf(latest);
        const first = content.firstElementChild;
        if (first?.tagName === "P" && latest.truncated) first.textContent = t("preview.truncated");
      } else if (latest?.kind === "image") {
        detail.textContent = detailOf(latest);
        if (!content.querySelector("img")) waiting();
      } else if (latest) render(latest);
    },
  };
}
