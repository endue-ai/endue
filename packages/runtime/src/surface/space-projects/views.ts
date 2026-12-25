import type {
  StudioProjectEvent as Activity,
  StudioProjectRecord as Project,
  StudioProjectQueue as Queue,
  StudioProjectTicketKind,
  StudioProjectTicketState,
  StudioProjectTicket as Ticket,
} from "@endue-ai/bridge";
import { type Child, h } from "../../shell/dom";
import { button, input, select, status, type Words } from "./controls";
import { type Draft, form } from "./forms";
import { ticketView } from "./ticket";

export type Screen =
  | "list"
  | "project"
  | "ticket"
  | "newProject"
  | "edit"
  | "newTicket"
  | "assign"
  | "activity"
  | "queue"
  | "plan";

interface PanelState {
  screen: Screen;
  canCreate: boolean;
  search: string;
  projects: Project[];
  failed: boolean;
  p?: Project;
  row?: Ticket;
  draft: Draft;
  state: StudioProjectTicketState;
  kind: "all" | StudioProjectTicketKind;
  rows: Ticket[];
  cursor?: string | null;
  history: Activity[];
  eventMore: boolean;
  activityOf: "project" | "ticket";
  queue?: Queue;
  order: string[];
  deps: Record<string, string[]>;
}
interface Actions {
  edit(mode: "newProject" | "newTicket" | "edit" | "assign"): void;
  setSearch(s: string): void;
  openProject(code: string): void;
  submit(): void;
  draw(): void;
  closeProject(): void;
  showQueue(): void;
  activity(mode: "project" | "ticket", more?: boolean): void;
  filter(state: StudioProjectTicketState, kind: "all" | StudioProjectTicketKind): void;
  tickets(more?: boolean): void;
  openTicket(key: string): void;
  changeTicket(mode: "start" | "close"): void;
  showPlan(): void;
  dispute(id: string): void;
  saveOrder(): void;
}
export function projectView(t: Words, model: PanelState, actions: Actions): Child[] {
  const {
    screen,
    canCreate,
    search,
    projects,
    failed,
    p,
    row,
    draft,
    state,
    kind,
    rows,
    cursor,
    history,
    eventMore,
    activityOf,
    queue,
    order,
    deps,
  } = model;
  const {
    edit,
    setSearch,
    openProject,
    submit,
    draw,
    closeProject,
    showQueue,
    activity,
    filter,
    tickets,
    openTicket,
    changeTicket,
    showPlan,
    dispute,
    saveOrder,
  } = actions;
  if (screen === "list")
    return [
      h("h2", {}, t("projects")),
      canCreate && button(t("newProject"), "new-project", () => edit("newProject")),
      input(t("search"), "search", search, (s) => {
        setSearch(s);
      }),
      projects.length
        ? projects
            .filter((x) => (x.name + " " + x.code).toLowerCase().includes(search.toLowerCase()))
            .map((x) =>
              button(x.code + " · " + x.name, "project-" + x.id, () => openProject(x.code)),
            )
        : !failed && h("p", {}, t("empty")),
    ];
  if (screen === "newProject" || screen === "edit" || screen === "newTicket" || screen === "assign")
    return [h("h2", {}, t(screen)), form(t, draft, screen, submit, draw, p?.code_provisional)];
  if (screen === "project" && p) {
    const one = p;
    return [
      h("small", {}, one.code),
      h("h2", {}, one.name),
      h("p", {}, status(t, one.status)),
      one.description && h("p", {}, one.description),
      h(
        "div",
        { class: "endue-actions" },
        one.viewer?.can_manage &&
          one.status !== "closed" &&
          button(t("edit"), "edit-project", () => edit("edit")),
        !one.is_default &&
          one.status !== "closed" &&
          (one.viewer?.can_close ?? one.viewer?.can_manage) &&
          button(t("closeProject"), "close-project", closeProject),
        button(t("queue"), "queue", showQueue),
        button(t("activity"), "activity", () => activity("project")),
      ),
      h("h3", {}, t("list")),
      one.viewer?.can_create_ticket &&
        one.status !== "closed" &&
        button(t("newTicket"), "new-ticket", () => edit("newTicket")),
      h(
        "div",
        { class: "endue-actions" },
        select(
          t("state"),
          "ticket-state",
          state,
          [
            ["open", t("open")],
            ["closed", t("closedTickets")],
          ],
          (v) => {
            filter(v, kind);
          },
        ),
        select(
          t("kind"),
          "ticket-kind",
          kind,
          (["all", "ticket", "thread", "child"] as const).map((k) => [k, t(k)]),
          (v) => {
            filter(state, v);
          },
        ),
      ),
      rows.length
        ? rows.map((r) =>
            button(
              r.summary.key + " · " + (r.content?.title ?? t("restricted")),
              "ticket-" + r.summary.id,
              () => openTicket(r.summary.key),
            ),
          )
        : h("p", {}, t("emptyTickets")),
      cursor && button(t("more"), "more", () => tickets(true)),
    ];
  }
  if (screen === "ticket" && row)
    return ticketView(t, row, {
      open: openTicket,
      assign: () => edit("assign"),
      start: () => changeTicket("start"),
      close: () => changeTicket("close"),
      activity: () => activity("ticket"),
      plan: showPlan,
      dispute,
    });
  if (screen === "activity")
    return [
      h("h2", {}, t("activity")),
      history.length
        ? history.map((e) =>
            h(
              "article",
              { class: "space-entry" },
              h("strong", {}, e.ticket_event.ticket.key, " · ", e.ticket_event.ticket.title),
              h("p", {}, e.ticket_event.kind, " · ", e.occurred_at),
              e.ticket_event.text && h("p", {}, e.ticket_event.text),
            ),
          )
        : h("p", {}, t("noEvents")),
      eventMore && button(t("more"), "more", () => activity(activityOf, true)),
    ];
  const plan = screen === "plan",
    can = plan ? row?.content?.viewer?.can_reorder : queue?.viewer.can_reorder;
  return [
    h("h2", {}, t(plan ? "plan" : "queue")),
    !plan &&
      queue &&
      queue.running.length > 0 &&
      h("p", {}, t("running"), " · ", queue.running.join(", ")),
    order.length
      ? h(
          "ol",
          {},
          order.map((k, i) =>
            h(
              "li",
              {},
              k,
              can &&
                h(
                  "div",
                  { class: "endue-actions" },
                  ...([-1, 1] as const).map((step) =>
                    button(
                      t(step === 1 ? "down" : "up"),
                      "move-" + k + "-" + step,
                      () => {
                        const pos = i + step;
                        order.splice(i, 1);
                        order.splice(pos, 0, k);
                        draw();
                      },
                      i + step < 0 || i + step >= order.length,
                    ),
                  ),
                ),
              plan &&
                (can
                  ? input(t("depends"), "depends-" + k, (deps[k] ?? []).join(", "), (v) => {
                      deps[k] = v.split(/[\s,]+/).filter(Boolean);
                    })
                  : h("p", {}, (deps[k] ?? []).join(", "))),
            ),
          ),
        )
      : h("p", {}, t("emptyQueue")),
    can && button(t("saveOrder"), "save-order", saveOrder),
  ];
}
