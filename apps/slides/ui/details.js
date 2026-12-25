// What shows instead of slides: the details view (name, size, format and why), a Keynote package's
// preview image, or a Google Slides shortcut's card with its address as selectable text.
import { formatText } from "./formats.js";
import { reasonText, sizeText } from "./said.js";

/** @typedef {import("./slides.js").Shown} Shown */

/** The why of an opened file that is not a deck, in the person's language. */
export function reasonOf(
  /** @type {import("@endue-ai/app-sdk").AppMessages["t"]} */ t,
  /** @type {import("./open.js").Opened} */ opened,
) {
  if (opened.kind === "deck") return "";
  return reasonText(t, opened.kind === "details" ? opened.reason : opened.sentence);
}

/**
 * @param {Document} doc @param {HTMLElement} section @param {Shown} model
 * @param {import("@endue-ai/app-sdk").AppMessages} messages
 */
export function renderDetails(doc, section, model, messages) {
  const { opened } = model;
  const { t } = messages;
  const heading = doc.createElement("h2");
  heading.id = "details-name";
  heading.textContent = model.name;
  const facts = doc.createElement("dl");
  for (const [term, value] of [
    [t("details.size"), sizeText(messages, model.size)],
    [t("details.format"), formatText(t, opened.format)],
    [t("details.path"), model.path],
  ]) {
    const dt = doc.createElement("dt");
    dt.textContent = term ?? "";
    const dd = doc.createElement("dd");
    dd.textContent = value ?? "";
    facts.append(dt, dd);
  }
  const why = doc.createElement("p");
  why.className = "why";
  why.textContent = reasonOf(t, opened);
  section.replaceChildren(heading, why, facts);
  if (opened.kind === "card") {
    const label = doc.createElement("p");
    label.className = "label";
    label.textContent = t("details.address");
    const url = doc.createElement("p");
    url.className = "desk-code is-wrap url";
    url.textContent = opened.url;
    section.append(label, url);
  }
  if (opened.kind === "preview") {
    for (const src of opened.images) {
      const img = doc.createElement("img");
      img.className = "preview";
      img.alt = t("details.preview", { name: model.name });
      img.src = src;
      section.append(img);
    }
  }
}
