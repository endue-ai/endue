/**
 * What each part of the inspector holds (ADR 0742), as endue.ai's panels: Profile's display name,
 * handle, role, intro, language and, folded, the agent's ID; Prompt's instructions and their
 * revisions; Model's default chat model; Settings' visibility, chat retention, on or off, and
 * Delete Agent after asking.
 */
import type { StudioAgentsFacetsResult } from "@endue-ai/bridge";
import { productText } from "@endue-ai/ui";
import type { ShellCtx } from "../../../shell/context";
import { type Child, h } from "../../../shell/dom";
import { boardText } from "../board-copy";
import type { EndueKey } from "../copy";
import { text } from "../parts";
import { when } from "../thread/model";
import { areaField, choiceField, type FieldHost, fieldValue, labelled, textField } from "./fields";

const LANGUAGES: [code: string, key: EndueKey][] = [
  ["ko", "inspLangKo"],
  ["en", "inspLangEn"],
  ["ja", "inspLangJa"],
  ["zh", "inspLangZh"],
  ["de", "inspLangDe"],
  ["fr", "inspLangFr"],
];

export function profilePart(ctx: ShellCtx, f: StudioAgentsFacetsResult, o: FieldHost): Child[] {
  const t = (key: EndueKey) => text(ctx, key);
  const language = fieldValue(o, "language");
  const languages = LANGUAGES.some(([code]) => code === language)
    ? LANGUAGES.map(([code, key]): [string, string] => [code, t(key)])
    : [
        [language, language] as [string, string],
        ...LANGUAGES.map(([c, k]): [string, string] => [c, t(k)]),
      ];
  return [
    labelled(t("inspName"), textField(o, "name", 100, { "data-first": "" }), t("inspNameHint")),
    labelled(
      t("inspHandle"),
      h("span", { class: "studio-insp-value", "data-handle": "" }, `@${f.agent.slug}`),
      t("inspHandleHint"),
    ),
    labelled(t("inspRole"), areaField(o, "role", 2, 2000), t("inspRoleHint")),
    labelled(t("inspIntro"), areaField(o, "description", 3, 300), t("inspIntroHint")),
    labelled(t("inspLanguage"), choiceField(o, "language", languages), t("inspLanguageHint")),
    h(
      "details",
      { class: "studio-insp-more" },
      h("summary", {}, t("inspAdvanced")),
      labelled(t("inspAgentId"), h("code", { class: "studio-insp-value" }, f.agent.id)),
    ),
  ];
}

export function modelPart(ctx: ShellCtx, f: StudioAgentsFacetsResult, o: FieldHost): Child[] {
  const models = o.control.state().models;
  const now = fieldValue(o, "model");
  const platform = models.platform;
  const options: [string, string][] = [
    [
      "",
      platform
        ? text(ctx, "inspModelPlatform", { model: platform })
        : text(ctx, "inspModelPlatformBare"),
    ],
    ...[...new Set([...(now ? [now] : []), ...models.items])].map((m): [string, string] => [m, m]),
  ];
  const fallback = f.settings?.model.fallback;
  return [
    h("p", { class: "studio-insp-hint" }, text(ctx, "inspModelHint")),
    labelled(
      text(ctx, "inspModelDefault"),
      models.state === "reading"
        ? h("span", { class: "studio-insp-value", role: "status" }, text(ctx, "reading"))
        : choiceField(o, "model", options),
    ),
    labelled(
      text(ctx, "inspModelFallback"),
      h("span", { class: "studio-insp-value" }, fallback || text(ctx, "inspModelUnused")),
    ),
  ];
}

export function settingsPart(
  ctx: ShellCtx,
  f: StudioAgentsFacetsResult,
  o: FieldHost & { name: string },
): Child[] {
  const t = (key: EndueKey, vars?: Record<string, string | number>) => text(ctx, key, vars);
  const s = o.control.state();
  const now = fieldValue(o, "visibility");
  const radio = (value: string, label: EndueKey, hint: EndueKey) =>
    h(
      "label",
      { class: "studio-insp-choice" },
      h("input", {
        class: "desk-check",
        type: "radio",
        name: `visibility-${f.agent.id}`,
        value,
        checked: now === value,
        "data-key": `insp-visibility-${value}`,
        ...(o.busy ? { disabled: true } : {}),
        onChange: () => {
          o.control.type("visibility", value);
          o.typed();
        },
      }),
      h(
        "span",
        { class: "studio-insp-choice-text" },
        h("span", { class: "studio-insp-label" }, t(label)),
        h("span", { class: "studio-insp-hint" }, t(hint)),
      ),
    );
  const on = f.agent.status === "active";
  const retention = f.settings?.chatHistoryRetention;
  return [
    h(
      "fieldset",
      { class: "studio-insp-group", "data-group": "visibility" },
      h("legend", { class: "studio-insp-label" }, t("inspVisibility")),
      h("span", { class: "studio-insp-hint" }, t("inspVisibilityHint")),
      radio("public", "inspPublic", "inspPublicHint"),
      radio("unlisted", "inspUnlisted", "inspUnlistedHint"),
      radio("private", "inspPrivate", "inspPrivateHint"),
    ),
    retention
      ? labelled(
          t("inspRetention"),
          h("span", { class: "studio-insp-value" }, t("inspDays", { n: retention })),
        )
      : null,
    h(
      "div",
      { class: "studio-insp-group", "data-group": "status" },
      h("span", { class: "studio-insp-label" }, t("inspStatus")),
      h("span", { class: "studio-insp-hint" }, t(on ? "inspStatusOn" : "inspStatusOff")),
      h(
        "button",
        {
          class: "btn btn-xs btn-outline",
          type: "button",
          "data-action": "inspect-status",
          ...(o.busy ? { disabled: true } : {}),
          onClick: () => void o.control.status(on ? "inactive" : "active"),
        },
        t(on ? "inspTurnOff" : "inspTurnOn"),
      ),
    ),
    h(
      "div",
      { class: "studio-insp-group studio-insp-danger", "data-group": "delete" },
      s.deleting
        ? [
            h("span", { class: "studio-insp-label" }, t("inspDeleteAsk", { name: o.name })),
            h("span", { class: "studio-insp-hint" }, productText(t("inspDeleteWarn"))),
            h(
              "div",
              { class: "studio-insp-actions" },
              h(
                "button",
                {
                  class: "btn btn-xs",
                  type: "button",
                  "data-action": "inspect-delete-cancel",
                  onClick: () => o.control.deleting(false),
                },
                t("inspCancel"),
              ),
              h(
                "button",
                {
                  class: "btn btn-xs btn-danger",
                  type: "button",
                  "data-action": "inspect-delete-yes",
                  ...(o.busy ? { disabled: true } : {}),
                  onClick: () => void o.control.remove(),
                },
                t("inspDeleteYes"),
              ),
            ),
          ]
        : h(
            "button",
            {
              class: "btn btn-xs btn-outline studio-insp-delete",
              type: "button",
              "data-action": "inspect-delete",
              onClick: () => o.control.deleting(true),
            },
            t("inspDelete"),
          ),
    ),
  ];
}

export function promptPart(ctx: ShellCtx, f: StudioAgentsFacetsResult, o: FieldHost): Child[] {
  const t = (key: EndueKey, vars?: Record<string, string | number>) => text(ctx, key, vars);
  const lang = ctx.store.get().lang;
  const source = (r: StudioAgentsFacetsResult["revisions"][number]) =>
    r.source === "restore"
      ? t("inspSourceRestore", { rev: r.restoredFromRev ?? "?" })
      : t(r.source === "migrated" ? "inspSourceMigrated" : "inspSourceManual");
  return [
    h("p", { class: "studio-insp-hint" }, t("inspPromptHint")),
    f.prompt
      ? h(
          "span",
          { class: "tag studio-insp-rev", "data-rev": String(f.prompt.rev) },
          t("inspActiveRev", { rev: f.prompt.rev }),
        )
      : null,
    areaField(o, "content", 14, 20_000, {
      "data-first": "",
      placeholder: t("inspPromptPlaceholder"),
      "aria-label": boardText(lang, "prompt"),
    }),
    h(
      "section",
      { class: "studio-insp-history", "data-history": "" },
      h("h3", { class: "studio-insp-label" }, t("inspHistory")),
      f.revisions.length
        ? h(
            "ol",
            { class: "studio-insp-revs" },
            f.revisions.map((r) =>
              h(
                "li",
                { class: "studio-insp-revrow", "data-revision": String(r.rev) },
                h(
                  "span",
                  { class: "studio-insp-revhead" },
                  h("span", { class: "studio-insp-label" }, t("inspRev", { rev: r.rev })),
                  h(
                    "span",
                    { class: "studio-insp-hint" },
                    `${source(r)} · ${when(lang, r.createdAt, ctx.wall())}`,
                  ),
                ),
                h("span", { class: "studio-insp-preview" }, r.preview),
                r.active
                  ? h("span", { class: "tag studio-insp-inuse" }, t("inspInUse"))
                  : h(
                      "button",
                      {
                        class: "btn btn-xs",
                        type: "button",
                        "data-action": "inspect-restore",
                        ...(o.busy ? { disabled: true } : {}),
                        onClick: () => void o.control.restore(r.rev),
                      },
                      t("inspRestore"),
                    ),
              ),
            ),
          )
        : h("p", { class: "studio-insp-hint", "data-none": "" }, t("inspHistoryEmpty")),
    ),
  ];
}
