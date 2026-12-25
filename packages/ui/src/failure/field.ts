/**
 * What is wrong with one field's value (`.desk-field-error` in errors.css, docs/design/errors.md): said
 * in the line the page keeps under the field, until the person writes in it again.
 */
import { iconPicture } from "../icon-picture";
import { productText } from "../product-name";

/** What takes back the words of each line that says something. */
const clears = new WeakMap<HTMLElement, () => void>();

/**
 * Says `said` in `line`, an element with an id that the page has from the start, and marks `field`
 * invalid and described by it. Without words both are as they were, and so they are at the next
 * character typed.
 */
export function showFieldError(field: HTMLElement, line: HTMLElement, said?: string | null): void {
  clears.get(line)?.();
  if (!said) return;
  const doc = line.ownerDocument;
  const described = field.getAttribute("aria-describedby");
  line.hidden = false;
  line.replaceChildren(iconPicture("alert", 12, doc), productText(said, doc));
  field.setAttribute("aria-invalid", "true");
  field.setAttribute("aria-describedby", described ? `${described} ${line.id}` : line.id);
  const clear = () => {
    clears.delete(line);
    field.removeEventListener("input", clear);
    field.removeAttribute("aria-invalid");
    if (described === null) field.removeAttribute("aria-describedby");
    else field.setAttribute("aria-describedby", described);
    line.replaceChildren();
  };
  field.addEventListener("input", clear);
  clears.set(line, clear);
}
