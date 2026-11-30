import { h, render } from "../../shell/dom";
import { button, select, type Words } from "./controls";
import type { DocumentPerson, DocumentRoster } from "./types";

export interface PeopleOptions {
  roster?: DocumentRoster;
  creator?: string | null;
  previous: DocumentPerson[];
  error: string;
  load(): void;
}

export function peopleField(
  t: Words,
  ids: string[],
  options: PeopleOptions,
  update: (ids: string[]) => void,
) {
  const field = h("fieldset", { class: "endue-question" });
  const roster = options.roster;
  const names = new Map(
    [...options.previous, ...(roster?.people ?? [])].map((p) => [p.user_id, p.display_name]),
  );
  let picked = [...ids];
  function set(next: string[]) {
    picked = next;
    update(next);
    draw();
  }
  function draw() {
    render(field, () => {
      const rows = picked.map((id) =>
        h(
          "li",
          { "data-person": id },
          names.get(id) || id,
          button(t("removePerson", { name: names.get(id) || id }), `remove-${id}`, () =>
            set(picked.filter((p) => p !== id)),
          ),
        ),
      );
      const candidates = (roster?.people ?? []).filter(
        (p) => !p.is_owner && p.user_id !== options.creator && !picked.includes(p.user_id),
      );
      let chosen = "";
      const add = button(
        t("addPerson"),
        "add-person",
        () => {
          if (chosen && !picked.includes(chosen) && picked.length < 50) set([...picked, chosen]);
        },
        true,
      );
      return [
        h("legend", {}, t("people")),
        rows.length ? h("ul", { class: "endue-lines" }, rows) : null,
        roster
          ? select(
              t("choosePerson"),
              "member",
              "",
              [
                ["", t("choosePerson")],
                ...candidates.map((p) => [p.user_id, p.display_name] as [string, string]),
              ],
              (v) => {
                chosen = v;
                add.disabled = !v || picked.length >= 50;
              },
            )
          : null,
        roster ? add : null,
        options.error
          ? h(
              "p",
              { role: "alert" },
              options.error,
              button(t("retry"), "retry-people", options.load),
            )
          : !roster
            ? h("p", { role: "status" }, t("loading"))
            : null,
        h("small", {}, t("peopleHint")),
      ];
    });
  }
  draw();
  return field;
}
