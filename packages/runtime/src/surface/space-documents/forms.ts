import type { Child } from "../../shell/dom";
import { h } from "../../shell/dom";
import { button, field, select, type Words } from "./controls";
import { type PeopleOptions, peopleField } from "./people";
import type { Access, Policy, SpaceDocument, Visibility } from "./types";
export interface Draft {
  title: string;
  body: string;
  icon: string;
  visibility: Visibility;
  policy: Policy;
  people: string[];
}
export const draftFrom = (d?: SpaceDocument): Draft => ({
  title: d?.title ?? "",
  body: d?.body ?? "",
  icon: d?.icon ?? "",
  visibility: d?.visibility ?? "public",
  policy: d?.post_policy ?? "members",
  people:
    d?.people
      ?.filter((p) => !p.is_owner && p.user_id !== d.created_by?.user_id)
      .map((p) => p.user_id) ?? [],
});
export function access(draft: Draft, previous?: SpaceDocument): Access {
  const before = draftFrom(previous).people;
  const changed =
    before.length !== draft.people.length || draft.people.some((id) => !before.includes(id));
  return {
    ...(draft.visibility !== previous?.visibility ? { visibility: draft.visibility } : {}),
    ...(draft.policy !== previous?.post_policy ? { post_policy: draft.policy } : {}),
    ...(draft.visibility === "private" && (previous?.visibility !== "private" || changed)
      ? { people: draft.people }
      : {}),
  };
}
export function editForm(
  t: Words,
  d: Draft,
  mode: "create" | "edit" | "settings",
  canManage: boolean,
  options: PeopleOptions,
  visibilityChanged: () => void,
  save: () => void,
  cancel: () => void,
) {
  const form = h("form", {
    class: "endue-question",
    onSubmit: (e: Event) => {
      e.preventDefault();
      if (form.reportValidity()) save();
    },
  });
  const children: Child[] = [];
  if (mode !== "settings")
    children.push(
      field(t("name"), "title", d.title, false, 120, (v) => (d.title = v)),
      field(t("icon"), "icon", d.icon, false, 32, (v) => (d.icon = v)),
      field(t("body"), "body", d.body, true, 200000, (v) => (d.body = v)),
    );
  if (mode !== "edit") {
    const people =
      d.visibility === "private"
        ? peopleField(t, d.people, options, (ids) => {
            d.people = ids;
          })
        : null;
    const choices: [Policy, string][] = [["members", t("members")]];
    if (canManage || d.policy === "managers") choices.push(["managers", t("managers")]);
    children.push(
      select<Visibility>(
        t("visibility"),
        "visibility",
        d.visibility,
        [
          ["public", t("public")],
          ["private", t("private")],
        ],
        (v) => {
          d.visibility = v;
          visibilityChanged();
        },
      ),
      select(t("policy"), "policy", d.policy, choices, (v) => (d.policy = v)),
      people,
    );
  }
  const submit = h(
    "button",
    {
      class: "btn btn-primary",
      type: "submit",
      "data-action": "save",
      disabled: mode !== "edit" && d.visibility === "private" && !options.roster,
    },
    t(mode === "create" ? "create" : "save"),
  );
  form.append(
    ...children.filter((c): c is Node => c instanceof Node),
    submit,
    button(t("cancel"), "cancel", cancel),
  );
  const title = form.querySelector<HTMLInputElement>('[name="title"]');
  if (title) {
    title.required = true;
    title.pattern = ".*\\S.*";
  }
  return form;
}
