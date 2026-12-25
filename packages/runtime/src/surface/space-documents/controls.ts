import { moduleText } from "../../i18n/messages";
import { h } from "../../shell/dom";
import * as catalogs from "./catalogs";
export const messages = moduleText("spaceDocs", catalogs);
export type Words = (
  key: Parameters<typeof messages>[1],
  vars?: Record<string, number | string>,
) => string;
export function button(
  label: string,
  action: string,
  click: () => void,
  disabled = false,
  primary = false,
) {
  return h(
    "button",
    {
      class: `btn ${primary ? "btn-primary" : "btn-outline"}`,
      type: "button",
      "data-action": action,
      "data-key": action,
      disabled,
      onClick: click,
    },
    label,
  );
}
export function field(
  label: string,
  name: string,
  value: string,
  multi: boolean,
  limit: number,
  input: (s: string) => void,
) {
  const el = multi
    ? h("textarea", { class: "desk-field", name, maxlength: limit, rows: name === "body" ? 12 : 3 })
    : h("input", { class: "desk-field", name, maxlength: limit });
  el.setAttribute("data-key", name);
  el.value = value;
  el.addEventListener("input", () => input(el.value));
  return h("label", { class: "desk-form-field" }, label, el);
}
export function select<T extends string>(
  label: string,
  name: string,
  value: T,
  options: [T, string][],
  change: (value: T) => void,
) {
  const e = h(
    "select",
    { class: "desk-field", name, "data-key": name },
    options.map(([v, title]) => h("option", { value: v }, title)),
  );
  e.value = value;
  e.addEventListener("change", () => change(e.value as T));
  return h("label", { class: "desk-form-field" }, label, e);
}
