/**
 * The Documents part of the window's Studio inspector (ADR 0746), as endue.ai's Documents panel:
 * what documents are for and where they are used, "Add document", and each document with its state
 * and endue.ai's hint, its version and when it changed, "Use in answers", Source (its text, read
 * only), Edit (a new version), Archive or Restore, and Delete after asking.
 */
import type { StudioDocument } from "@endue-ai/bridge";
import type { ShellCtx } from "../../../shell/context";
import { type Child, h } from "../../../shell/dom";
import type { EndueKey } from "../copy";
import { text } from "../parts";
import { when } from "../thread/model";
import { bytesOf, type KnowledgeControl, MAX_TEXT } from "./knowledge-control";

const STATES: Record<StudioDocument["state"], [label: EndueKey, hint: EndueKey | undefined]> = {
  searchable: ["knStateSearchable", undefined],
  processing: ["knStateProcessing", "knHintProcessing"],
  updating: ["knStateUpdating", "knHintUpdating"],
  stale: ["knStateStale", "knHintStale"],
  failed: ["knStateFailed", "knHintFailed"],
  excluded: ["knStateExcluded", "knHintExcluded"],
  archived: ["knStateArchived", "knHintArchived"],
};

export function knowledgePart(ctx: ShellCtx, k: KnowledgeControl): Child[] {
  const t = (key: EndueKey, vars?: Record<string, string | number>) => text(ctx, key, vars);
  const s = k.state();
  const lang = ctx.store.get().lang;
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

  const form = (kind: "add" | "edit", draft: { title: string; content: string }) => {
    const title = h("input", {
      class: "input",
      type: "text",
      id: `kn-${kind}-title`,
      maxlength: "200",
      value: draft.title,
      placeholder: t("knTitlePlaceholder"),
      "data-key": `kn-${kind}-title`,
      "data-field": "kn-title",
      onInput: (e: Event) => k.type("title", (e.target as HTMLInputElement).value),
    });
    const content = h("textarea", {
      class: "input studio-insp-area",
      id: `kn-${kind}-content`,
      rows: "8",
      placeholder: t("knContentPlaceholder"),
      "data-key": `kn-${kind}-content`,
      "data-field": "kn-content",
      onInput: (e: Event) => {
        const value = (e.target as HTMLTextAreaElement).value;
        k.type("content", value);
        const big = bytesOf(value) > MAX_TEXT;
        const note = (e.target as HTMLElement).parentElement?.querySelector<HTMLElement>(
          "[data-too-large]",
        );
        if (note) note.hidden = !big;
      },
    });
    content.value = draft.content;
    return h(
      "form",
      {
        class: "studio-mem-add",
        "data-form": `knowledge-${kind}`,
        "aria-label": t(kind === "add" ? "knAdd" : "knEdit"),
        onSubmit: (e: Event) => {
          e.preventDefault();
          void (kind === "add" ? k.add() : k.save());
        },
      },
      h("h3", { class: "studio-insp-label" }, t(kind === "add" ? "knAdd" : "knEdit")),
      h(
        "div",
        { class: "studio-insp-field" },
        h("label", { class: "studio-insp-label", for: `kn-${kind}-title` }, t("knTitle")),
        title,
      ),
      h(
        "div",
        { class: "studio-insp-field" },
        h("label", { class: "studio-insp-label", for: `kn-${kind}-content` }, t("knContent")),
        content,
        h(
          "span",
          {
            class: "studio-insp-failed",
            "data-too-large": "",
            hidden: bytesOf(draft.content) <= MAX_TEXT,
          },
          t("knTooLarge"),
        ),
      ),
      kind === "edit" ? h("p", { class: "studio-insp-hint" }, t("knEditNote")) : null,
      h(
        "div",
        { class: "studio-insp-actions" },
        button(
          `kn-${kind}-cancel`,
          "inspCancel",
          () => void (kind === "add" ? k.adding(false) : k.edit(undefined)),
        ),
        h(
          "button",
          {
            class: "btn btn-xs btn-primary",
            type: "submit",
            "data-action": `kn-${kind}-save`,
            ...(s.busy ? { disabled: true } : {}),
          },
          t(kind === "add" ? "knAddButton" : "knSaveNew"),
        ),
      ),
    );
  };

  const row = (doc: StudioDocument) => {
    const [label, hint] = STATES[doc.state];
    if (s.editing?.id === doc.id)
      return h(
        "li",
        { class: "studio-ab-row", "data-document": doc.id },
        s.editing.draft
          ? form("edit", s.editing.draft)
          : h("p", { class: "studio-insp-hint", role: "status" }, t("reading")),
      );
    const meta = [
      doc.versionNo ? t("knVersion", { n: doc.versionNo }) : "",
      doc.updatedAt ? t("knUpdated", { when: when(lang, doc.updatedAt, ctx.wall()) }) : "",
    ].filter(Boolean);
    return h(
      "li",
      { class: "studio-ab-row", "data-document": doc.id, "data-state": doc.state },
      h(
        "div",
        { class: "studio-ab-head" },
        h("span", { class: "studio-insp-label" }, doc.title),
        h("span", { class: "tag", "data-doc-state": doc.state }, t(label)),
      ),
      hint ? h("p", { class: "studio-insp-hint" }, t(hint)) : null,
      meta.length ? h("p", { class: "studio-insp-hint" }, meta.join(" · ")) : null,
      doc.archived
        ? null
        : h(
            "label",
            { class: "studio-insp-choice" },
            h("input", {
              class: "desk-check",
              type: "checkbox",
              role: "switch",
              checked: doc.enabled,
              "data-switch": doc.id,
              ...(s.busy ? { disabled: true } : {}),
              onChange: (e: Event) =>
                void k.change(doc, { enabled: (e.target as HTMLInputElement).checked }),
            }),
            h("span", { class: "studio-insp-hint" }, t("knUse")),
          ),
      s.viewing?.id === doc.id
        ? h(
            "div",
            { class: "studio-kn-source", "data-source": doc.id },
            s.viewing.content === undefined
              ? h("p", { class: "studio-insp-hint", role: "status" }, t("reading"))
              : h("pre", { class: "studio-kn-text" }, s.viewing.content),
            button("kn-source-close", "inspClose", () => void k.open(undefined)),
          )
        : null,
      h(
        "div",
        { class: "studio-mem-actions" },
        s.deleting === doc.id
          ? [
              h("span", { class: "studio-insp-label" }, t("knDeleteAsk", { title: doc.title })),
              h("span", { class: "studio-insp-hint" }, t("knDeleteWarn")),
              button("kn-delete-cancel", "inspCancel", () => k.askDelete(undefined)),
              button("kn-delete-yes", "knRemove", () => void k.remove(doc), " btn-danger"),
            ]
          : [
              s.viewing?.id === doc.id ? null : button("kn-open", "knOpen", () => void k.open(doc)),
              doc.archived ? null : button("kn-edit", "knEdit", () => void k.edit(doc)),
              button(
                "kn-archive",
                doc.archived ? "knRestore" : "knArchive",
                () => void k.change(doc, { archived: !doc.archived }),
              ),
              button("kn-delete", "knRemove", () => k.askDelete(doc.id)),
            ],
      ),
    );
  };

  return [
    h(
      "div",
      { class: "studio-mem-top" },
      h("p", { class: "studio-insp-hint" }, t("knIntro")),
      s.adding ? null : button("kn-add", "knAdd", () => k.adding(true)),
    ),
    h("p", { class: "studio-insp-hint" }, t("knScope")),
    s.adding ? form("add", s.adding) : null,
    s.conflict ? h("p", { class: "studio-insp-failed", role: "alert" }, t("knConflict")) : null,
    s.failure
      ? h("p", { class: "studio-insp-failed", role: "alert" }, t("inspFailed", { why: s.failure }))
      : null,
    s.list.state === "failed"
      ? h(
          "p",
          { class: "studio-insp-failed", role: "alert" },
          t("sideUnread", { why: s.list.failure }),
        )
      : s.list.state === "reading" && !s.list.items.length
        ? h("p", { class: "studio-insp-hint", role: "status" }, t("reading"))
        : s.list.items.length
          ? h("ul", { class: "studio-ab-list" }, s.list.items.map(row))
          : h(
              "div",
              { class: "studio-ab-foot", "data-none": "" },
              h("p", { class: "studio-insp-label" }, t("knEmpty")),
              h("p", { class: "studio-insp-hint" }, t("knEmptyHint")),
            ),
  ];
}
