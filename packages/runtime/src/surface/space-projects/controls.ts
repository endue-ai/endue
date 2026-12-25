import { dateField } from "@endue-ai/ui";
import { camelKey, moduleText } from "../../i18n/messages";
import { h } from "../../shell/dom";
import * as catalogs from "./catalogs";

export { button, select } from "../space-documents/controls";
export const projectText = moduleText("projects", catalogs);
export type Words = (
  key: Parameters<typeof projectText>[1],
  params?: Record<string, string | number>,
) => string;
export function status(t: Words, s: string) {
  const key = (
    [
      "planned",
      "active",
      "closed",
      "todo",
      "inProgress",
      "review",
      "done",
      "running",
      "waiting",
    ] as const
  ).find((k) => k === camelKey(s));
  return key ? t(key) : s;
}
let dates = 0;
export function input(
  label: string,
  name: string,
  value: string,
  set: (v: string) => void,
  options: {
    required?: boolean;
    max?: number;
    multi?: boolean;
    type?: string;
    pattern?: string;
  } = {},
) {
  const attrs = {
    name,
    "data-key": name,
    required: options.required,
    maxlength: options.max,
  };
  const el = options.multi
    ? h("textarea", { class: "desk-field", ...attrs, rows: 4 })
    : h("input", {
        class: "desk-field",
        ...attrs,
        type: options.type ?? "text",
        pattern: options.pattern,
      });
  el.value = value;
  el.addEventListener("input", () => set(el.value));
  if (options.type !== "date") return h("label", { class: "desk-form-field" }, label, el);
  // The button that opens the month is no part of the field's name.
  dates += 1;
  el.id = `project-date-${dates}`;
  const words = h("label", { class: "desk-label", for: el.id }, label);
  const field = h("div", { class: "desk-form-field" }, words, el);
  dateField(el as HTMLInputElement);
  return field;
}
export function checkbox(label: string, checked: boolean, set: (v: boolean) => void) {
  const el = h("input", { class: "desk-check", type: "checkbox" });
  el.checked = checked;
  el.addEventListener("change", () => set(el.checked));
  return h("label", { class: "desk-choice" }, el, h("span", {}, label));
}
export function submit(label: string) {
  return h("button", { class: "btn btn-primary", type: "submit" }, label);
}
