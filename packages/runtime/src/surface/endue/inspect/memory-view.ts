/**
 * The Memory part of the window's Studio inspector (ADR 0743), as endue.ai's Memory panel: how many
 * the agent keeps, a search and "+ Add"; the form a new memory is written in; and the memories in
 * endue.ai's groups: Commitments with their status and the way on, Knowledge (facts and rules),
 * Log (the newest three, the rest folded) and Archived (folded). A row pins, edits, puts away or
 * deletes after asking; an archived one comes back.
 */
import type { StudioMemoryCategory, StudioMemoryItem } from "@endue-ai/bridge";
import type { ShellCtx } from "../../../shell/context";
import { type Child, h } from "../../../shell/dom";
import { icon } from "../../../shell/icons";
import type { EndueKey } from "../copy";
import { text } from "../parts";
import type { MemoryControl } from "./memory-control";

/** The log rows shown before "N past entries · Expand". */
const LOG_SHOWN = 3;

const KINDS: Record<StudioMemoryCategory, [label: EndueKey, hint: EndueKey]> = {
  semantic: ["memCatSemantic", "memCatSemanticHint"],
  procedural: ["memCatProcedural", "memCatProceduralHint"],
  prospective: ["memCatProspective", "memCatProspectiveHint"],
  episodic: ["memCatEpisodic", "memCatEpisodicHint"],
};

const STATUSES: Record<string, EndueKey> = {
  open: "memStatusOpen",
  waiting: "memStatusWaiting",
  done: "memStatusDone",
  cancelled: "memStatusCancelled",
  failed: "memStatusFailed",
};

export function memoryPart(ctx: ShellCtx, m: MemoryControl): Child[] {
  const t = (key: EndueKey, vars?: Record<string, string | number>) => text(ctx, key, vars);
  const s = m.state();
  const button = (action: string, label: EndueKey, run: () => void, extra = "") =>
    h(
      "button",
      {
        class: `btn btn-xs${extra}`,
        type: "button",
        "data-action": action,
        ...(s.busy ? { disabled: true } : {}),
        onClick: run,
      },
      t(label),
    );

  const row = (memory: StudioMemoryItem) => {
    const editing = s.editing?.id === memory.id;
    const asking = s.deleting === memory.id;
    const area = h("textarea", {
      class: "input studio-insp-area",
      rows: "3",
      maxlength: "4000",
      "data-key": `mem-edit-${memory.id}`,
      "aria-label": t("memContent"),
      ...(s.busy ? { disabled: true } : {}),
      onInput: (e: Event) => m.typeEdit((e.target as HTMLTextAreaElement).value),
    });
    area.value = s.editing?.text ?? memory.text;
    return h(
      "li",
      { class: "studio-mem-row", "data-memory": memory.id },
      h(
        "div",
        { class: "studio-mem-head" },
        h("span", { class: "tag", "data-kind": memory.category }, t(KINDS[memory.category][0])),
        memory.status
          ? h(
              "span",
              { class: "tag studio-mem-status", "data-status": memory.status },
              t(STATUSES[memory.status] ?? "memStatusOpen"),
            )
          : null,
        memory.pinned
          ? h(
              "span",
              { class: "studio-mem-pin", role: "img", "aria-label": t("memPin") },
              icon("pin", 12),
            )
          : null,
      ),
      editing ? area : h("p", { class: "studio-mem-text" }, memory.text),
      h(
        "div",
        { class: "studio-mem-actions" },
        editing
          ? [
              button("mem-edit-cancel", "inspCancel", () => m.edit(undefined)),
              button("mem-edit-save", "inspSave", () => void m.saveEdit(), " btn-primary"),
            ]
          : asking
            ? [
                h("span", { class: "studio-insp-hint" }, t("memDeleteAsk")),
                button("mem-delete-cancel", "inspCancel", () => m.askDelete(undefined)),
                button(
                  "mem-delete-yes",
                  "memDelete",
                  () => void m.remove(memory.id),
                  " btn-danger",
                ),
              ]
            : memory.archived
              ? [
                  button(
                    "mem-restore",
                    "memRestore",
                    () => void m.change(memory, { archived: false }),
                  ),
                  button("mem-delete", "memDelete", () => m.askDelete(memory.id)),
                ]
              : [
                  memory.status === "open"
                    ? button("mem-advance", "memAdvance", () => void m.advance(memory, "waiting"))
                    : null,
                  memory.status === "open" || memory.status === "waiting"
                    ? button("mem-complete", "memComplete", () => void m.advance(memory, "done"))
                    : null,
                  button(
                    "mem-pin",
                    memory.pinned ? "memUnpin" : "memPin",
                    () => void m.change(memory, { pinned: !memory.pinned }),
                  ),
                  button("mem-edit", "memEdit", () => m.edit(memory)),
                  button(
                    "mem-archive",
                    "sideArchiveRow",
                    () => void m.change(memory, { archived: true }),
                  ),
                  button("mem-delete", "memDelete", () => m.askDelete(memory.id)),
                ],
      ),
    );
  };

  const group = (
    key: string,
    title: EndueKey,
    hint: EndueKey,
    rows: StudioMemoryItem[],
    more?: Child,
  ) =>
    rows.length
      ? h(
          "section",
          { class: "studio-mem-group", "data-group": key },
          h("h3", { class: "studio-insp-label" }, t(title)),
          h("p", { class: "studio-insp-hint" }, t(hint)),
          h("ul", { class: "studio-mem-list" }, rows.map(row)),
          more ?? null,
        )
      : null;

  const items = s.list.items;
  const live = items.filter((x) => !x.archived);
  const commitments = live.filter((x) => x.category === "prospective");
  const knowledge = live
    .filter((x) => x.category === "semantic" || x.category === "procedural")
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  const log = live.filter((x) => x.category === "episodic");
  const archived = items.filter((x) => x.archived);
  const fold = (group: "log" | "archived", label: string) =>
    h(
      "button",
      {
        class: "btn btn-xs studio-mem-fold",
        type: "button",
        "data-action": `mem-fold-${group}`,
        onClick: () => m.fold(group),
      },
      label,
    );

  const searchField = h("input", {
    class: "input",
    type: "search",
    value: s.query,
    placeholder: t("memSearch"),
    "aria-label": t("memSearch"),
    "data-key": "mem-search",
    "data-field": "mem-search",
    onInput: (e: Event) => m.search((e.target as HTMLInputElement).value),
  });

  return [
    h(
      "div",
      { class: "studio-mem-top" },
      h("p", { class: "studio-insp-hint", "data-total": "" }, t("memIntro", { n: s.list.total })),
      s.adding ? null : button("mem-add", "memAdd", () => m.adding(true)),
    ),
    s.adding ? addForm(ctx, m) : searchField,
    s.failure
      ? h("p", { class: "studio-insp-failed", role: "alert" }, t("inspFailed", { why: s.failure }))
      : null,
    s.list.state === "failed"
      ? h(
          "p",
          { class: "studio-insp-failed", role: "alert" },
          t("sideUnread", { why: s.list.failure }),
        )
      : s.list.state === "reading" && !items.length
        ? h("p", { class: "studio-insp-hint", role: "status" }, t("reading"))
        : !items.length
          ? h(
              "p",
              { class: "studio-insp-hint", "data-none": "" },
              t(s.query.trim() ? "memEmptySearch" : "memEmpty"),
            )
          : null,
    group("commitments", "memGroupCommit", "memGroupCommitHint", commitments),
    group("knowledge", "memGroupKnow", "memGroupKnowHint", knowledge),
    group(
      "log",
      "memGroupLog",
      "memGroupLogHint",
      s.logOpen ? log : log.slice(0, LOG_SHOWN),
      !s.logOpen && log.length > LOG_SHOWN
        ? fold("log", t("memLogExpand", { n: log.length - LOG_SHOWN }))
        : null,
    ),
    archived.length
      ? h(
          "section",
          { class: "studio-mem-group", "data-group": "archived" },
          h("h3", { class: "studio-insp-label" }, t("memGroupArchived")),
          h("p", { class: "studio-insp-hint" }, t("memGroupArchivedHint")),
          s.archivedOpen ? h("ul", { class: "studio-mem-list" }, archived.map(row)) : null,
          fold(
            "archived",
            s.archivedOpen
              ? t("memArchivedCollapse")
              : t("memArchivedExpand", { n: archived.length }),
          ),
        )
      : null,
  ];
}

function addForm(ctx: ShellCtx, m: MemoryControl): HTMLElement {
  const t = (key: EndueKey) => text(ctx, key);
  const s = m.state();
  const draft = s.adding;
  if (!draft) return h("div");
  const keyed = draft.category === "semantic" || draft.category === "procedural";
  const kind = h(
    "select",
    {
      class: "input",
      id: "mem-add-type",
      "data-key": "mem-add-type",
      "data-field": "mem-add-type",
      onChange: (e: Event) => m.kind((e.target as HTMLSelectElement).value as StudioMemoryCategory),
    },
    (Object.keys(KINDS) as StudioMemoryCategory[]).map((c) =>
      h("option", { value: c, selected: c === draft.category }, text(ctx, KINDS[c][0])),
    ),
  );
  const key = h("input", {
    class: "input",
    type: "text",
    id: "mem-add-key",
    maxlength: "200",
    value: draft.key,
    placeholder: t("memKeyPlaceholder"),
    "data-key": "mem-add-key",
    "data-field": "mem-add-key",
    onInput: (e: Event) => m.type("key", (e.target as HTMLInputElement).value),
  });
  const content = h("textarea", {
    class: "input studio-insp-area",
    id: "mem-add-text",
    rows: "4",
    maxlength: "4000",
    placeholder: t("memContentPlaceholder"),
    "data-key": "mem-add-text",
    "data-field": "mem-add-text",
    onInput: (e: Event) => m.type("text", (e.target as HTMLTextAreaElement).value),
  });
  content.value = draft.text;
  return h(
    "form",
    {
      class: "studio-mem-add",
      "data-form": "memory",
      "aria-label": t("memAddTitle"),
      onSubmit: (e: Event) => {
        e.preventDefault();
        void m.add();
      },
    },
    h("h3", { class: "studio-insp-label" }, t("memAddTitle")),
    h(
      "div",
      { class: "studio-insp-field" },
      h("label", { class: "studio-insp-label", for: "mem-add-type" }, t("memType")),
      kind,
      h("span", { class: "studio-insp-hint" }, t(KINDS[draft.category][1])),
    ),
    keyed
      ? h(
          "div",
          { class: "studio-insp-field" },
          h("label", { class: "studio-insp-label", for: "mem-add-key" }, t("memKey")),
          key,
        )
      : null,
    h(
      "div",
      { class: "studio-insp-field" },
      h("label", { class: "studio-insp-label", for: "mem-add-text" }, t("memContent")),
      content,
    ),
    h(
      "label",
      { class: "studio-insp-choice" },
      h("input", {
        class: "desk-check",
        type: "checkbox",
        checked: draft.pinned,
        "data-field": "mem-add-pinned",
        onChange: (e: Event) => m.type("pinned", (e.target as HTMLInputElement).checked),
      }),
      h("span", { class: "studio-insp-hint" }, t("memPinned")),
    ),
    h(
      "div",
      { class: "studio-insp-actions" },
      h(
        "button",
        {
          class: "btn btn-xs",
          type: "button",
          "data-action": "mem-add-cancel",
          onClick: () => m.adding(false),
        },
        t("inspCancel"),
      ),
      h(
        "button",
        {
          class: "btn btn-xs btn-primary",
          type: "submit",
          "data-action": "mem-add-save",
          ...(s.busy ? { disabled: true } : {}),
        },
        t("memAddButton"),
      ),
    ),
  );
}
