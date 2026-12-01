import { moduleText } from "../../i18n/messages";
import { h } from "../../shell/dom";
import en from "./en.json";
import ko from "./ko.json";
export const workText = moduleText("spaceWork", { en, ko });
export type Word = Parameters<typeof workText>[1];
export type Words = (key: Word, vars?: Record<string, string | number>) => string;
export function label(w: Words, value: string) {
  return Object.hasOwn(en, `spaceWork.${value}`) ? w(value as Word) : value;
}
export function action(
  title: string,
  key: string,
  click: () => void,
  disabled = false,
  danger = false,
) {
  return h(
    "button",
    {
      class: `btn ${danger ? "btn-danger" : "btn-outline"}`,
      type: "button",
      "data-work": key,
      disabled,
      onClick: click,
    },
    title,
  );
}
export { field, select } from "../space-documents/controls";
