import type {
  StudioProjectEvent as Activity,
  StudioProjectRecord as Project,
  StudioProjectQueue as Queue,
  StudioProjectTicketKind,
  StudioProjectTicketState,
  StudioProjectTicket as Ticket,
} from "@endue-ai/bridge";
import type { Lang } from "../../shell/copy";
import { h } from "../../shell/dom";
import { elsewhere } from "../endue/failures";
import { projectText, type Words } from "./controls";
import { blank } from "./forms";
import { renderProjectPanel } from "./frame";
import { assignee, projectDraft, projectEdit, ticketDraft } from "./payloads";
import { projectRequests } from "./requests";
import type { ProjectClient } from "./types";
import { projectView, type Screen } from "./views";

export function spaceProjects(space: string, api: ProjectClient, lang: () => Lang) {
  const el = h("section", { class: "endue-view", "data-space-projects": space });
  const t: Words = (k, p) => projectText(lang(), k, p);
  let screen: Screen = "list",
    live = true,
    search = "";
  let projects: Project[] = [],
    canCreate = false,
    p: Project | undefined,
    row: Ticket | undefined,
    rows: Ticket[] = [],
    cursor: string | null | undefined,
    state: StudioProjectTicketState = "open",
    kind: "all" | StudioProjectTicketKind = "all";
  let draft = blank(),
    baseline = "",
    key = "",
    queue: Queue | undefined,
    order: string[] = [],
    deps: Record<string, string[]> = {},
    original = "";
  let history: Activity[] = [],
    eventCursor = "",
    eventMore = false,
    activityOf: "project" | "ticket" = "project";
  let confirm: { msg: string; label: string; run: () => void } | undefined;
  const isForm = () =>
    screen === "edit" || screen === "newProject" || screen === "newTicket" || screen === "assign";
  const dirty = () =>
    isForm()
      ? JSON.stringify(draft) !== baseline
      : (screen === "plan" || screen === "queue") && JSON.stringify({ order, deps }) !== original;
  function ask(msg: string, label: string, run: () => void) {
    confirm = { msg, label, run };
    draw();
  }
  function leave(done: () => void) {
    if (progress.writing) return;
    if (dirty()) ask(t("dirty"), t("discard"), done);
    else done();
  }
  const { progress, run } = projectRequests(
    lang,
    () => live,
    draw,
    () => {
      p = undefined;
      row = undefined;
      rows = [];
      projects = [];
      canCreate = false;
      draft = blank();
      queue = undefined;
      order = [];
      deps = {};
      history = [];
      screen = "list";
    },
  );
  function list() {
    screen = "list";
    void run(
      () => api.list(space, {}),
      (v) => {
        projects = v.projects;
        canCreate = v.can_create === true;
      },
    );
  }
  function selected(project: Project) {
    if (project.space_id !== space) throw elsewhere();
    p = project;
    row = undefined;
    screen = "project";
  }
  async function projectData(code: string) {
    const [one, page] = await Promise.all([
      api.get(space, { code }),
      api.tickets(space, { code, state, kind: kind === "all" ? undefined : kind, limit: 20 }),
    ]);
    return { one, page };
  }
  function openProject(code: string) {
    state = "open";
    kind = "all";
    void run(
      () => projectData(code),
      ({ one, page }) => {
        selected(one);
        rows = page.items;
        cursor = page.next_cursor;
      },
    );
  }
  function tickets(more = false) {
    if (!p) return;
    const code = p.code;
    void run(
      () =>
        api.tickets(space, {
          code,
          state,
          kind: kind === "all" ? undefined : kind,
          cursor: more ? (cursor ?? undefined) : undefined,
          limit: 20,
        }),
      (v) => {
        const ids = new Set(more ? rows.map((x) => x.summary.id) : []);
        rows = [...(more ? rows : []), ...v.items.filter((x) => !ids.has(x.summary.id))];
        cursor = v.next_cursor;
      },
    );
  }
  function ticket(value: Ticket) {
    row = value;
    screen = "ticket";
  }
  function openTicket(key: string) {
    void run(() => api.ticket(space, { key }), ticket);
  }
  function edit(mode: "newProject" | "edit" | "newTicket" | "assign") {
    draft = blank(mode === "edit" ? p : undefined);
    if (mode === "assign" && row?.content?.assignee) {
      draft.assigneeKind = row.content.assignee.kind;
      draft.assigneeId = row.content.assignee.id;
    }
    screen = mode;
    key = crypto.randomUUID();
    baseline = JSON.stringify(draft);
    delete progress.trouble;
    draw();
  }
  function submit() {
    if (screen === "newProject") {
      const fields = projectDraft(draft);
      void run(
        () => api.create(space, { draft: fields }),
        (one) => {
          selected(one);
          rows = [];
          cursor = undefined;
          state = "open";
          kind = "all";
        },
        true,
      );
    } else if (screen === "edit" && p) {
      const old = p,
        fields = projectEdit(old, draft);
      void run(() => api.update(space, { code: old.code, edit: fields }), selected, true);
    } else if (screen === "newTicket" && p) {
      const code = p.code;
      void run(
        () => api.createTicket(space, { code, draft: ticketDraft(draft, key) }),
        ticket,
        true,
      );
    } else if (screen === "assign" && row?.content?.revision !== undefined) {
      const k = row.summary.key,
        revision = row.content.revision;
      void command(k, () =>
        api.assignTicket(space, { key: k, revision, assignee: assignee(draft) }),
      );
    }
  }
  function command(k: string, update: () => Promise<unknown>) {
    return run(
      async () => {
        await update();
        return k;
      },
      (key) => {
        if (row?.content) row.content.viewer = undefined;
        screen = "ticket";
        openTicket(key);
      },
      true,
    );
  }
  function changeTicket(action: "close" | "start") {
    const key = row?.summary.key,
      revision = row?.content?.revision;
    if (!key || revision === undefined) return;
    const go = () =>
      command(key, () =>
        action === "start"
          ? api.startTicket(space, { key, revision })
          : api.closeTicket(space, { key, revision }),
      );
    if (action === "close") ask(t("closePrompt", { name: key }), t("confirmClose"), go);
    else void go();
  }
  function closeProject() {
    if (!p) return;
    const { code, revision, name } = p;
    ask(
      t("closePrompt", { name }),
      t("confirmClose"),
      () => void run(() => api.close(space, { code, revision }), selected, true),
    );
  }
  function snapshot() {
    original = JSON.stringify({ order, deps });
  }
  function showQueue() {
    if (!p) return;
    const code = p.code;
    void run(
      () => api.queue(space, { code }),
      (v) => {
        queue = v;
        order = [...v.waiting];
        deps = {};
        snapshot();
        screen = "queue";
      },
    );
  }
  function showPlan() {
    const plan = row?.content?.plan;
    if (!plan) return;
    order = [...plan.order];
    deps = structuredClone(plan.deps);
    snapshot();
    screen = "plan";
    draw();
  }
  function saveOrder() {
    if (screen === "queue" && queue && p) {
      const { code } = p,
        { revision } = queue;
      void run(
        () => api.setQueue(space, { code, revision, waiting: order }),
        (v) => {
          queue = v;
          order = [...v.waiting];
          snapshot();
        },
        true,
      );
    } else if (screen === "plan" && row?.content?.plan) {
      const key = row.summary.key,
        rev = row.content.plan.revision;
      void run(
        () => api.setPlan(space, { key, plan: { expected_plan_revision: rev, order, deps } }),
        ticket,
        true,
      );
    }
  }
  function activity(filter: "project" | "ticket", more = false) {
    const target = filter === "project" ? p?.code : row?.summary.key;
    if (!target) return;
    void run(
      () => api.events(space, { filter, target, after: more ? eventCursor : undefined, limit: 30 }),
      (v) => {
        const seen = new Set(more ? history.map((x) => x.event_id) : []);
        history = [...(more ? history : []), ...v.events.filter((e) => !seen.has(e.event_id))];
        eventCursor = v.next_cursor;
        eventMore = v.has_more;
        activityOf = filter;
        screen = "activity";
      },
    );
  }
  function parent() {
    if (screen === "list") return;
    if (screen === "newProject" || screen === "project") {
      list();
      return;
    }
    if (
      (screen === "activity" && activityOf === "ticket") ||
      screen === "plan" ||
      screen === "assign"
    ) {
      if (row) openTicket(row.summary.key);
      return;
    }
    if (p) openProject(p.code);
    else list();
  }
  function refresh() {
    if (screen === "list") list();
    else if (screen === "project" && p) openProject(p.code);
    else if (screen === "ticket" && row) openTicket(row.summary.key);
    else if (screen === "activity") activity(activityOf);
    else if (screen === "queue") leave(showQueue);
    else if (screen === "plan" && row) leave(() => openTicket(row!.summary.key));
  }
  function body() {
    return projectView(
      t,
      {
        screen,
        canCreate,
        search,
        projects,
        failed: progress.trouble !== undefined,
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
      },
      {
        edit,
        setSearch(v) {
          search = v;
          draw();
        },
        openProject,
        submit,
        draw,
        closeProject,
        showQueue,
        activity,
        filter(s, k) {
          state = s;
          kind = k;
          rows = [];
          tickets();
        },
        tickets,
        openTicket,
        changeTicket,
        showPlan,
        dispute(id) {
          const key = row?.summary.key;
          if (key)
            ask(
              t("dispute"),
              t("dispute"),
              () => void run(() => api.dispute(space, { key, assumption_id: id }), ticket, true),
            );
        },
        saveOrder,
      },
    );
  }
  function draw() {
    if (!live) return;
    renderProjectPanel(el, t, {
      confirmation: confirm,
      canBack: screen !== "list",
      canRefresh: !isForm(),
      busy: progress.busy,
      trouble: progress.trouble,
      back: () => leave(parent),
      refresh,
      content: body,
      cancel() {
        confirm = undefined;
        draw();
      },
      accept() {
        const go = confirm?.run;
        confirm = undefined;
        go?.();
      },
    });
  }
  list();
  return {
    el,
    draw,
    leave,
    off() {
      live = false;
      el.replaceChildren();
    },
  };
}
