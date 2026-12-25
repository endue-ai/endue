import type { StudioProjectRecord as Project, StudioProjectAssigneeKind } from "@endue-ai/bridge";
import { h } from "../../shell/dom";
import { checkbox, input, select, submit, type Words } from "./controls";

export function blank(p?: Project) {
  return {
    name: p?.name ?? "",
    code: p?.code ?? "",
    description: p?.description ?? "",
    start: p?.starts_on ?? "",
    end: p?.ends_on ?? "",
    status: p?.status ?? "planned",
    room: p?.default_room_id ?? "",
    team: p?.default_team_id ?? "",
    newRoom: false,
    roomAgents: "",
    visibility: "public",
    title: "",
    acceptance: "",
    workflow: false,
    startNow: false,
    parent: "",
    follows: "",
    assigneeKind: "none" as "none" | StudioProjectAssigneeKind,
    assigneeId: "",
  };
}
export type Draft = ReturnType<typeof blank>;
export function form(
  t: Words,
  d: Draft,
  mode: "newProject" | "edit" | "newTicket" | "assign",
  send: () => void,
  redraw: () => void,
  provisional = false,
) {
  const project = mode === "newProject" || mode === "edit";
  const edit = (
    name: keyof Draft,
    label: Parameters<Words>[0],
    opts: Parameters<typeof input>[4] = {},
  ) =>
    input(
      t(label),
      name,
      String(d[name]),
      (v) => {
        Object.assign(d, { [name]: v });
      },
      opts,
    );
  const person = () => [
    select(
      t("assigneeType"),
      "assigneeType",
      d.assigneeKind,
      (["none", "team", "agent", "member"] as const).map((k) => [k, t(k)]),
      (k) => {
        d.assigneeKind = k;
        redraw();
      },
    ),
    d.assigneeKind !== "none" && edit("assigneeId", "assigneeId", { required: true, max: 128 }),
  ];
  return h(
    "form",
    {
      class: "project-form",
      onSubmit: (e: Event) => {
        e.preventDefault();
        send();
      },
    },
    project
      ? [
          edit("name", "name", { required: true, max: 80 }),
          (mode === "newProject" || provisional) &&
            edit("code", "code", { required: true, max: 6, pattern: "[A-Z][A-Z0-9]{1,5}" }),
          edit("description", "description", { multi: true, max: 2000 }),
          select(
            t("status"),
            "status",
            d.status,
            (mode === "edit" && d.status === "active"
              ? ["active" as const]
              : (["planned", "active"] as const)
            ).map((k) => [k, t(k)]),
            (s) => {
              d.status = s;
            },
          ),
          edit("start", "datesStart", { type: "date" }),
          edit("end", "datesEnd", { type: "date" }),
          !d.newRoom && edit("room", "roomId", { max: 128 }),
          mode === "newProject" && [
            edit("team", "teamId", { max: 128 }),
            checkbox(t("newRoom"), d.newRoom, (v) => {
              d.newRoom = v;
              redraw();
            }),
            d.newRoom && [
              edit("roomAgents", "roomAgents", { required: true }),
              select(
                t("roomPrivacy"),
                "roomPrivacy",
                d.visibility,
                [
                  ["public", t("public")],
                  ["private", t("private")],
                ],
                (v) => {
                  d.visibility = v;
                },
              ),
            ],
          ],
        ]
      : mode === "assign"
        ? person()
        : [
            edit("title", "title", { required: true, max: 160 }),
            edit("description", "description", { multi: true, max: 4000 }),
            checkbox(t("workflow"), d.workflow, (v) => {
              d.workflow = v;
              redraw();
            }),
            d.workflow
              ? [edit("acceptance", "acceptance", { multi: true }), edit("parent", "parent")]
              : [edit("room", "roomId"), ...person(), edit("follows", "follows")],
            checkbox(t("startNow"), d.startNow, (v) => {
              d.startNow = v;
            }),
          ],
    submit(
      t(
        mode === "edit" || mode === "assign"
          ? "save"
          : mode === "newProject"
            ? "createProject"
            : "createTicket",
      ),
    ),
  );
}
