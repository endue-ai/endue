import { type ErrorPanel, failureLine } from "../../failure";
import { type Child, h, render } from "../../shell/dom";
import { button, type Words } from "./controls";

export interface Confirmation {
  msg: string;
  label: string;
  run(): void;
}
export function renderProjectPanel(
  el: HTMLElement,
  t: Words,
  view: {
    confirmation?: Confirmation;
    canBack: boolean;
    canRefresh: boolean;
    busy: boolean;
    trouble: ErrorPanel | undefined;
    cancel(): void;
    accept(): void;
    back(): void;
    refresh(): void;
    content(): Child[];
  },
) {
  const prompt = view.confirmation;
  render(el, () => [
    prompt
      ? h(
          "section",
          { role: "group" },
          h("p", {}, prompt.msg),
          button(prompt.label, "confirm", view.accept),
          button(t("cancel"), "cancel", view.cancel),
        )
      : [
          h(
            "div",
            { class: "endue-actions" },
            view.canBack && button(t("back"), "back", view.back, view.busy),
            view.canRefresh && button(t("refresh"), "refresh", view.refresh, view.busy),
          ),
          view.trouble && failureLine(view.trouble),
          view.busy && h("p", { role: "status" }, t("busy")),
          h("fieldset", { class: "desk-fieldset", disabled: view.busy }, ...view.content()),
        ],
  ]);
}
