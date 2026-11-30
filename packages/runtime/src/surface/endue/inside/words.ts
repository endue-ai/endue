import { moduleText } from "../../../i18n/messages";
import type { ShellCtx } from "../../../shell/context";
import { h } from "../../../shell/dom";
import en from "./en.json";
import ko from "./ko.json";

const translate = moduleText("spaceInside", { en, ko });
export function words(
  ctx: ShellCtx,
  key: Parameters<typeof translate>[1],
  args?: Record<string, string>,
) {
  return translate(ctx.store.get().lang, key, args);
}

export const button = (label: string, action: string, click: () => void) =>
  h(
    "button",
    {
      type: "button",
      class: "btn btn-outline",
      "data-key": action,
      "data-action": action,
      onClick: click,
    },
    label,
  );
