import { failureLine } from "../../failure";
import type { Lang } from "../../shell/copy";
import { type Child, h, render } from "../../shell/dom";
import { leads, timeline } from "../../shell/timeline";
import { elsewhere, unchanged, unread } from "../endue/failures";
import { button, messages, type Words } from "./controls";
import { access, draftFrom, editForm } from "./forms";
import { listRows, PAGE } from "./list";
import { documentRoster, explicitGrants } from "./roster";
import type {
  DocumentClient,
  DocumentPage,
  DocumentStatus,
  History,
  RevisionBody,
  SpaceDocument,
} from "./types";

type Screen = "list" | "read" | "create" | "edit" | "settings" | "history" | "revision";

/** Mount an editor for one space. The owner disposes it when the account or selected space changes. */
export function spaceDocuments(space: string, api: DocumentClient, lang: () => Lang) {
  const el = h("section", { class: "endue-view", "data-space-documents": space });
  const t: Words = (key, vars) => messages(lang(), key, vars);
  let screen: Screen = "list";
  let query = "",
    search = "",
    offset = 0,
    status: DocumentStatus = "active";
  let page: DocumentPage | undefined,
    doc: SpaceDocument | undefined,
    history: History | undefined,
    past: RevisionBody | undefined;
  let draft = draftFrom(),
    initial = "";
  let busy = false,
    live = true,
    failure: unknown,
    generation = 0;
  let retry: (() => void) | undefined;
  let confirm: { description: string; action: string; run: () => void } | undefined;
  function to(next: Screen) {
    confirm = undefined;
    failure = undefined;
    retry = undefined;
    screen = next;
    draw();
  }
  async function request<T>(call: () => Promise<T>, success: (v: T) => void, repeat?: () => void) {
    if (busy || !live) return;
    const version = ++generation;
    busy = true;
    failure = undefined;
    confirm = undefined;
    retry = undefined;
    draw();
    try {
      const answer = await call();
      if (!live || version !== generation) return;
      busy = false;
      success(answer);
    } catch (e) {
      if (!live || version !== generation) return;
      busy = false;
      failure = e;
      retry = repeat;
    }
    if (live && version === generation) draw();
  }
  const list = () => {
    screen = "list";
    void request(
      () => api.list(space, { ...(query ? { q: query } : {}), status, offset, limit: PAGE }),
      (p) => {
        if (p.items.length === 0 && offset > 0 && offset >= p.total) {
          offset = Math.max(0, Math.floor((p.total - 1) / PAGE) * PAGE);
          list();
          return;
        }
        page = p;
      },
      list,
    );
  };
  const show = (d: SpaceDocument) => {
    if (d.space_id !== space) throw elsewhere();
    doc = d;
    to("read");
  };
  const open = (id: string) =>
    void request(
      () => api.get(space, id),
      show,
      () => open(id),
    );
  const versions = () => {
    if (doc)
      void request(
        () => api.history(space, doc!.id),
        (v) => {
          history = v;
          to("history");
        },
        versions,
      );
  };
  const revision = (n: number) => {
    if (doc)
      void request(
        () => api.revision(space, doc!.id, n),
        (v) => {
          past = v;
          to("revision");
        },
        () => revision(n),
      );
  };
  let prepared = false;
  const roster = documentRoster(
    () => api.people(space),
    () => live,
    () => {
      preparePeople();
      draw();
    },
  );
  const creator = () =>
    screen === "create" ? roster.state.value?.viewerId : doc?.created_by?.user_id;
  function preparePeople() {
    if (
      prepared ||
      !roster.state.value ||
      draft.visibility !== "private" ||
      (screen !== "settings" && screen !== "create")
    )
      return;
    prepared = true;
    draft.people = explicitGrants(draft.people, roster.state.value, creator());
  }
  function loadPeople() {
    if (draft.visibility === "private" && !roster.state.value) void roster.load();
    preparePeople();
    draw();
  }
  function edit(mode: "create" | "edit" | "settings") {
    draft = draftFrom(mode === "create" ? undefined : doc);
    initial = JSON.stringify(draft);
    prepared = false;
    to(mode);
    if (mode !== "edit" && draft.visibility === "private") void loadPeople();
  }
  function ask(description: string, action: string, run: () => void) {
    confirm = { description, action, run };
    draw();
  }
  const cancelEdit = () => {
    const leave = () => {
      if (screen === "create") to("list");
      else to("read");
    };
    if (initial !== JSON.stringify(draft)) ask(t("unsaved"), t("discard"), leave);
    else leave();
  };
  function save() {
    if (screen !== "edit" && draft.visibility === "private" && !roster.state.value) return;
    if (screen === "create" && page?.can_create) {
      const title = draft.title.trim();
      if (!title) return;
      void request(
        () =>
          api.create(space, {
            title,
            body: draft.body,
            ...(draft.icon.trim() ? { icon: draft.icon.trim() } : {}),
            ...access(draft),
          }),
        show,
      );
    } else if (doc && screen === "edit" && doc.can_edit) {
      const current = doc;
      const title = draft.title.trim();
      if (!title) return;
      void request(
        () =>
          api.edit(space, current.id, {
            base_revision: current.revision,
            title,
            body: draft.body,
            ...(draft.icon !== (current.icon ?? "") ? { icon: draft.icon || null } : {}),
          }),
        show,
      );
    } else if (doc && screen === "settings" && doc.can_manage) {
      const id = doc.id;
      const changes = access(draft, doc);
      if (Object.keys(changes).length) void request(() => api.settings(space, id, changes), show);
      else to("read");
    }
  }
  function readRows(d: SpaceDocument): Child[] {
    const archived = d.status === "archived",
      action = archived ? "restore" : "archive";
    return [
      button(t("list"), "list", list),
      h(
        "header",
        {},
        h("h2", {}, [d.icon, d.title].filter(Boolean).join(" ")),
        h("span", { class: "endue-line-meta" }, t("version", { n: d.revision })),
      ),
      h(
        "div",
        { class: "endue-actions" },
        d.can_edit && button(t("edit"), "edit", () => edit("edit"), false, true),
        button(t("history"), "history", versions),
      ),
      h("pre", { class: "document-body" }, d.body || t("emptyBody")),
      d.can_manage &&
        h(
          "div",
          { class: "endue-actions" },
          button(t("access"), "settings", () => edit("settings")),
          button(t(action), action, () =>
            ask(
              t(archived ? "confirmRestore" : "confirmArchive"),
              t(action),
              () => void request(() => api[action](space, d.id), show),
            ),
          ),
          button(t("remove"), "remove", () =>
            ask(
              t("permanent"),
              t("remove"),
              () =>
                void request(
                  () => api.remove(space, d.id),
                  () => {
                    doc = undefined;
                    list();
                  },
                ),
            ),
          ),
        ),
    ];
  }
  function contents(): Child[] {
    if (screen === "list")
      return listRows(t, page, status, offset, search, failure !== undefined, {
        input: (v) => {
          search = v;
        },
        search: (v) => {
          query = v;
          offset = 0;
          list();
        },
        filter: (s) => {
          status = s;
          offset = 0;
          list();
        },
        move: (n) => {
          offset = n;
          list();
        },
        create: () => edit("create"),
        open,
      });
    if (screen === "create" || screen === "edit" || screen === "settings")
      return [
        h("h2", {}, t(screen === "create" ? "new" : screen === "settings" ? "access" : "edit")),
        editForm(
          t,
          draft,
          screen,
          page?.can_manage ?? false,
          {
            roster: roster.state.value,
            creator: creator(),
            previous: screen === "settings" ? (doc?.people ?? []) : [],
            failure:
              roster.state.failure === undefined
                ? undefined
                : unread(lang(), roster.state.failure, () => void loadPeople()),
          },
          () => void loadPeople(),
          save,
          cancelEdit,
        ),
        failure !== undefined &&
          doc &&
          screen === "edit" &&
          button(t("reload"), "reload", () => ask(t("unsaved"), t("reload"), () => open(doc!.id))),
      ];
    if (!doc) return [];
    if (screen === "history" && history)
      return [
        button(t("back"), "back", () => to("read")),
        h("h2", {}, t("history")),
        history.items.length
          ? timeline(
              history.items.map((v) => ({
                text: leads(
                  `${t("version", { n: v.revision })} · ${v.title}`,
                  { "data-action": "revision" },
                  () => revision(v.revision),
                ),
                at: v.created_at,
              })),
              lang(),
            )
          : h("p", {}, t("noHistory")),
      ];
    if (screen === "revision" && past) {
      const current = doc,
        selected = past;
      return [
        button(t("back"), "back", () => to("history")),
        h("h2", {}, selected.title),
        h("p", {}, t("version", { n: selected.revision })),
        h("pre", { class: "document-body" }, selected.body),
        current.can_edit &&
          selected.revision !== current.revision &&
          button(t("restoreVersion"), "restore-revision", () =>
            ask(
              t("nextVersion"),
              t("restoreVersion"),
              () =>
                void request(
                  () => api.restoreRevision(space, current.id, selected.revision, current.revision),
                  show,
                ),
            ),
          ),
      ];
    }
    return readRows(doc);
  }
  function draw() {
    if (!live) return;
    el.setAttribute("aria-busy", String(busy));
    render(el, () =>
      busy
        ? [h("p", { role: "status" }, t("loading"))]
        : confirm
          ? [
              h(
                "div",
                { role: "group" },
                h("p", {}, confirm.description),
                button(confirm.action, "confirm", confirm.run, false, true),
                button(t("cancel"), "cancel", () => {
                  confirm = undefined;
                  draw();
                }),
              ),
            ]
          : [
              ...contents(),
              failure !== undefined &&
                failureLine(retry ? unread(lang(), failure, retry) : unchanged(lang(), failure)),
            ],
    );
  }
  list();
  return {
    el,
    draw,
    leave(done: () => void) {
      if (busy) return;
      if (
        (screen === "edit" || screen === "settings" || screen === "create") &&
        initial !== JSON.stringify(draft)
      ) {
        ask(t("unsaved"), t("discard"), done);
      } else done();
    },
    off: () => {
      live = false;
      generation++;
      el.replaceChildren();
    },
  };
}
