// endue ID by its mark: wherever the sign-in names "endue ID", its "ID" is the hand-written mark
// endue.ai draws, in the product colour (`--desk-product-mark`, ADR 0777), so the account reads as
// endue ID at a glance.
import { productName } from "@endue-ai/ui";

const NAME = "endue ID";

/** The mark: "endue" and the hand-written ID, read and copied as "endue ID". */
export function idMark(className = "endue-id") {
  const mark = productName("id");
  mark.classList.add(...className.split(" ").filter(Boolean));
  return mark;
}

/**
 * `text` with each "endue ID" in it drawn as the mark, in one span so a button's gap does not open
 * between the words and the name; text without it stays plain.
 * @returns {Array<Node | string>}
 */
export function withIdMark(text) {
  const parts = text.split(NAME);
  if (parts.length === 1) return [text];
  const line = document.createElement("span");
  parts.forEach((part, i) => {
    if (i > 0) line.append(idMark());
    if (part) line.append(part);
  });
  return [line];
}
