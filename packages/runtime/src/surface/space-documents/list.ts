import { type Child, h } from "../../shell/dom";
import { button, type Words } from "./controls";
import type { DocumentPage, DocumentStatus } from "./types";
export const PAGE = 50;
export function listRows(
  t: Words,
  page: DocumentPage | undefined,
  status: DocumentStatus,
  offset: number,
  search: string,
  failed: boolean,
  on: {
    search(value: string): void;
    input(value: string): void;
    filter(status: DocumentStatus): void;
    move(offset: number): void;
    create(): void;
    open(id: string): void;
  },
): Child[] {
  const field = h("input", {
    name: "search",
    type: "search",
    class: "desk-field",
    "aria-label": t("find"),
    placeholder: t("find"),
    maxlength: 200,
    value: search,
    onInput: () => {
      on.input(field.value);
    },
  });
  const submit = () => {
    on.search(field.value.trim());
  };
  return [
    h("h2", {}, t("title")),
    h(
      "form",
      {
        class: "endue-actions",
        onSubmit: (e: Event) => {
          e.preventDefault();
          submit();
        },
      },
      field,
      h("button", { class: "btn", type: "submit", "data-action": "search" }, t("search")),
    ),
    h(
      "div",
      { class: "endue-actions" },
      (["active", "archived"] as const).map((s) =>
        h(
          "button",
          {
            type: "button",
            class: "btn",
            "aria-pressed": String(status === s),
            onClick: () => {
              on.filter(s);
            },
          },
          t(s),
        ),
      ),
    ),
    page?.can_create && button(t("new"), "new", on.create, false, true),
    page?.items.length
      ? h(
          "ul",
          { class: "endue-lines" },
          page.items.map((d) =>
            h(
              "li",
              { class: "endue-line" },
              button(d.title, "open", () => on.open(d.id)),
              h("span", { class: "endue-line-meta" }, d.excerpt),
            ),
          ),
        )
      : !failed && h("p", { role: "status" }, t("empty")),
    page &&
      page.total > PAGE &&
      h(
        "div",
        { class: "endue-actions" },
        button(
          t("prev"),
          "previous",
          () => {
            on.move(Math.max(0, offset - PAGE));
          },
          offset === 0,
        ),
        h(
          "span",
          {},
          t("page", {
            from: offset + 1,
            to: Math.min(offset + page.items.length, page.total),
            n: page.total,
          }),
        ),
        button(
          t("next"),
          "next",
          () => {
            on.move(offset + PAGE);
          },
          offset + PAGE >= page.total,
        ),
      ),
  ];
}
