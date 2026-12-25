// The details view for a file the page view cannot show (damaged, encrypted, a variant Docs does
// not read), the Pages preview image, and the Google Drive shortcut card: name, size, format, why.
import { formatText, reasonText, sizeText } from "../said.js";

/**
 * @param {Document} doc
 * @param {{ facts: HTMLElement, reason: HTMLElement, preview: HTMLImageElement, url: HTMLElement }} els
 * @param {import("../docs.js").Shown & { doc: import("../model.js").Details }} shown
 * @param {import("@endue-ai/app-sdk").AppMessages} messages
 */
export function renderDetails(doc, els, shown, messages) {
  const { facts, reason, preview, url } = els;
  const { t } = messages;
  const rows = [
    [t("details.size"), sizeText(messages, shown.size)],
    [t("details.format"), formatText(t, shown.doc.format, shown.doc.formatName)],
    [t("details.where"), shown.path],
  ];
  facts.replaceChildren(
    ...rows.flatMap(([term, value]) => {
      const dt = doc.createElement("dt");
      dt.textContent = term ?? "";
      const dd = doc.createElement("dd");
      dd.textContent = value ?? "";
      return [dt, dd];
    }),
  );
  reason.textContent = reasonText(t, shown.doc.reason);
  const src = shown.doc.preview?.src;
  preview.hidden = !src?.startsWith("data:image/");
  if (src && !preview.hidden) {
    preview.src = src;
    preview.alt = t(shown.doc.preview?.alt ?? "");
  } else preview.removeAttribute("src");
  url.hidden = !shown.doc.url;
  url.replaceChildren();
  if (shown.doc.url) {
    const label = doc.createElement("span");
    label.textContent = `${t("details.address")} `;
    const code = doc.createElement("code");
    code.className = "selectable";
    code.textContent = shown.doc.url;
    url.append(label, code);
  }
}
