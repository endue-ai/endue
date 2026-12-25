// desk-universal-view's stat and detail as DOM (ADR 0103); its chart is universal-chart.ts.
import { type DetailModel, type StatModel, UNIVERSAL_ROLES } from "../universal";
import { element } from "./base";
import type { Drawing } from "./universal-draw";
import type { UiWord } from "./words";

/** One number, large, or the view's empty text when there is nothing to show. */
export function drawStat(model: StatModel, empty?: string, locale?: string): HTMLElement {
  const root = element("div", { class: "stat", "data-aggregate": model.aggregate });
  const value = element("span", { class: "stat-value" });
  value.textContent = model.value === null ? "—" : model.value.toLocaleString(locale);
  root.append(value);
  if ((model.value === null || model.value === 0) && empty) {
    const note = element("span", { class: "stat-note" });
    note.textContent = empty;
    root.append(note);
  }
  return root;
}

const ROLES: ReadonlySet<string> = new Set<string>(UNIVERSAL_ROLES);

/** What the detail calls a role; a field of the entry's own is spelled out from its name. */
export const roleLabel = (d: Drawing) => (role: string) =>
  ROLES.has(role) ? d.say(`role.${role}` as UiWord) : undefined;

/** One entry: its title, then a label and a value per field. */
export function drawDetail(model: DetailModel, d: Drawing): HTMLElement {
  const root = element("div", { class: "detail" });
  if (!model.row) return root;
  const head = d.make(model.row, "div");
  head.setAttribute("class", "entry detail-head");
  const title = element("span", { class: "entry-title" });
  title.textContent = model.row.title || model.row.id || d.say("view.untitled");
  head.append(title);
  const list = element("dl", { class: "detail-fields" });
  for (const field of model.fields) {
    const term = element("dt");
    term.textContent = field.label;
    const value = element("dd");
    value.textContent = field.value;
    list.append(term, value);
  }
  root.append(head, list);
  return root;
}
