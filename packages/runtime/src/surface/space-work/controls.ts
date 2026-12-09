import { camelKey, moduleText } from "../../i18n/messages";
import { h } from "../../shell/dom";
import * as catalogs from "./catalogs";
export const workText = moduleText("spaceWork", catalogs);
export type Word = Parameters<typeof workText>[1];
export type Words = (key: Word, vars?: Record<string, string | number>) => string;
export function label(w: Words, value: string) {
  const key = camelKey(value);
  return Object.hasOwn(catalogs.en, `spaceWork.${key}`) ? w(key as Word) : value;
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
