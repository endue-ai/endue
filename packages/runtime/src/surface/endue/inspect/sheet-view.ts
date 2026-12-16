/**
 * The Character, Wallpaper, Outputs and Workspace parts of the window's Studio inspector (ADR 0748),
 * as endue.ai's panels show them: the face the agent uses, changed on endue.ai; the wallpaper in
 * force, the five built-in ones and Off; the files the agent made, each opening on endue.ai; and
 * its workspaces, looked inside on endue.ai.
 */
import type { StudioAgentsFacetsResult, StudioBuiltinWallpaper } from "@endue-ai/bridge";
import type { ShellCtx } from "../../../shell/context";
import { type Child, h } from "../../../shell/dom";
import { agentHome, facePicture, WEB } from "../../../system/endue";
import { openPage } from "../../../system/endue-open";
import { boardText, boardWord } from "../board-copy";
import { type EndueKey, endueLocale } from "../copy";
import { text } from "../parts";
import { when } from "../thread/model";
import { onWeb } from "./reach-view";
import type { SheetControl } from "./sheet-control";

type Vars = Record<string, string | number>;

/** The wallpapers endue.ai ships, with their words. */
const BUILTINS: [StudioBuiltinWallpaper, EndueKey][] = [
  ["glyphs", "shWallpaperGlyphs"],
  ["constellation", "shWallpaperConstellation"],
  ["flow", "shWallpaperFlow"],
  ["ripple", "shWallpaperRipple"],
  ["nebula", "shWallpaperNebula"],
];

const failure = (ctx: ShellCtx, why: string): Child =>
  why
    ? h("p", { class: "studio-insp-failed", role: "alert" }, text(ctx, "inspFailed", { why }))
    : null;

export function characterPart(ctx: ShellCtx, f: StudioAgentsFacetsResult): Child[] {
  const t = (key: EndueKey, vars?: Vars) => text(ctx, key, vars);
  const picture = facePicture(ctx.store.get().endue.pictures[f.agent.id]);
  const name = f.identity?.name ?? f.agent.name;
  const about = f.identity?.description ?? f.agent.description ?? "";
  return [
    h(
      "div",
      { class: "studio-sh-face", "data-character": "" },
      picture
        ? h("img", { class: "studio-sh-picture", src: picture, alt: "", draggable: "false" })
        : h("span", { class: "studio-sh-initial", "aria-hidden": "true" }, [...name][0] ?? "?"),
      h(
        "div",
        { class: "studio-insp-field" },
        h("span", { class: "studio-insp-hint" }, t("shCharacterNow")),
        h("span", { class: "studio-insp-label" }, name),
        about ? h("span", { class: "studio-insp-hint" }, about) : null,
      ),
    ),
    h("p", { class: "studio-insp-label" }, t("shCharacterAsk")),
    h("p", { class: "studio-insp-hint" }, t("shCharacterNote")),
    h("div", { class: "studio-ab-foot" }, onWeb(ctx, f.agent.id, "character", "shCharacterEdit")),
  ];
}

export function wallpaperPart(
  ctx: ShellCtx,
  f: StudioAgentsFacetsResult,
  c: SheetControl,
): Child[] {
  const lang = ctx.store.get().lang;
  const t = (key: EndueKey, vars?: Vars) => text(ctx, key, vars);
  const s = c.state();
  const now = f.theme?.wallpaper;
  const builtin = now?.source === "builtin" ? now.id : undefined;
  const named = now
    ? builtin
      ? (boardWord(lang, "wallpaper", builtin) ?? builtin)
      : (now.name ?? now.id)
    : undefined;
  const choice = (id: StudioBuiltinWallpaper | null, label: string, hint?: string) =>
    h(
      "li",
      { class: "studio-ab-row", "data-wallpaper": id ?? "off" },
      h(
        "div",
        { class: "studio-ab-head" },
        h("span", { class: "studio-insp-label" }, label),
        (id ?? undefined) === builtin && (id || !now)
          ? h("span", { class: "tag", "data-current": "" }, t("shWallpaperInUse"))
          : h(
              "button",
              {
                class: "btn btn-xs",
                type: "button",
                "data-action": `sh-wallpaper-${id ?? "off"}`,
                ...(s.busy ? { disabled: true } : {}),
                onClick: () => void c.wallpaper(id),
              },
              t(id ? "shWallpaperUse" : "shWallpaperOff"),
            ),
      ),
      hint ? h("p", { class: "studio-insp-hint" }, hint) : null,
    );
  return [
    h(
      "div",
      { class: "studio-insp-field", "data-wallpaper-now": "" },
      h("span", { class: "studio-insp-hint" }, t("shWallpaperNow")),
      h("span", { class: "studio-insp-label" }, named ?? t("shWallpaperNone")),
      now ? null : h("span", { class: "studio-insp-hint" }, t("shWallpaperNoneHint")),
    ),
    h("p", { class: "studio-insp-hint" }, t("shWallpaperHint")),
    failure(ctx, s.failure),
    h("ul", { class: "studio-ab-list" }, [
      ...BUILTINS.map(([id, hint]) => choice(id, boardWord(lang, "wallpaper", id) ?? id, t(hint))),
      choice(null, t("shWallpaperNone")),
    ]),
    h(
      "div",
      { class: "studio-ab-foot" },
      h("p", { class: "studio-insp-hint" }, t("shWallpaperElsewhere")),
      onWeb(ctx, f.agent.id, "wallpaper", "shWallpaperCreate"),
    ),
  ];
}

/** A file's size as the desk's language writes it. */
function size(lang: string, bytes: number): string {
  const units = ["byte", "kilobyte", "megabyte", "gigabyte"] as const;
  let n = bytes;
  let at = 0;
  while (n >= 1000 && at < units.length - 1) {
    n /= 1000;
    at += 1;
  }
  return new Intl.NumberFormat(lang, {
    style: "unit",
    unit: units[at],
    unitDisplay: "short",
    maximumFractionDigits: at ? 1 : 0,
  }).format(n);
}

export function outputsPart(ctx: ShellCtx, agentId: string, c: SheetControl): Child[] {
  const lang = ctx.store.get().lang;
  const t = (key: EndueKey, vars?: Vars) => text(ctx, key, vars);
  const o = c.state().outputs;
  const open = (url: string) => (e: MouseEvent) =>
    void openPage(ctx, url, e).catch(() => undefined);
  const rows = o.items.map((file) => {
    const ext = /\.([A-Za-z0-9]{1,8})$/.exec(file.name)?.[1]?.toUpperCase();
    const meta = [
      ext,
      file.sizeBytes === undefined ? undefined : size(endueLocale(lang), file.sizeBytes),
      when(lang, file.updatedAt, ctx.wall()),
    ].filter(Boolean);
    return h(
      "li",
      { class: "studio-ab-row", "data-output": file.id },
      h(
        "div",
        { class: "studio-ab-head" },
        h("span", { class: "studio-insp-label studio-sh-name" }, file.name),
        h(
          "button",
          {
            class: "btn btn-xs",
            type: "button",
            "data-action": "sh-output-open",
            onClick: open(`${WEB}/outputs/${encodeURIComponent(file.id)}`),
          },
          t("rcOpen"),
        ),
      ),
      file.description ? h("p", { class: "studio-insp-hint" }, file.description) : null,
      h("p", { class: "studio-insp-hint" }, meta.join(" · ")),
    );
  });
  return [
    h("p", { class: "studio-insp-hint" }, t("shOutputsIntro")),
    o.state === "failed"
      ? h(
          "div",
          { class: "studio-ab-foot", role: "alert" },
          h("p", { class: "studio-insp-failed" }, t("shOutputsFailed")),
          h(
            "button",
            {
              class: "btn btn-xs",
              type: "button",
              "data-action": "sh-outputs-retry",
              onClick: () => void (o.page ? c.moreOutputs() : c.readOutputs()),
            },
            t("shOutputsRetry"),
          ),
        )
      : null,
    o.items.length
      ? h("ul", { class: "studio-ab-list" }, rows)
      : o.state === "read"
        ? h("p", { class: "studio-insp-hint", "data-none": "" }, t("shOutputsEmpty"))
        : o.state === "failed"
          ? null
          : h("p", { class: "studio-insp-hint", role: "status" }, t("reading")),
    h(
      "div",
      { class: "studio-ab-foot" },
      o.more
        ? h(
            "button",
            {
              class: "btn btn-xs",
              type: "button",
              "data-action": "sh-outputs-more",
              ...(c.state().busy ? { disabled: true } : {}),
              onClick: () => void c.moreOutputs(),
            },
            t("shOutputsMore"),
          )
        : null,
      h(
        "button",
        {
          class: "btn btn-xs",
          type: "button",
          "data-action": "sh-outputs-all",
          onClick: open(`${agentHome(agentId)}/outputs`),
        },
        t("shOutputsAll"),
      ),
    ),
  ];
}

export function workspacesPart(ctx: ShellCtx, f: StudioAgentsFacetsResult): Child[] {
  const lang = ctx.store.get().lang;
  const t = (key: EndueKey, vars?: Vars) => text(ctx, key, vars);
  const mine = f.devices.filter((d) => d.workspace);
  return [
    h("p", { class: "studio-insp-hint" }, t("shWorkspaceIntro")),
    mine.length
      ? h(
          "ul",
          { class: "studio-ab-list" },
          mine.map((d) =>
            h(
              "li",
              { class: "studio-ab-row", "data-workspace": d.id },
              h("span", { class: "studio-insp-label" }, d.name),
              h("p", { class: "studio-insp-hint" }, boardText(lang, d.kind)),
            ),
          ),
        )
      : h("p", { class: "studio-insp-hint", "data-none": "" }, t("shWorkspaceNone")),
    h("div", { class: "studio-ab-foot" }, onWeb(ctx, f.agent.id, "workspaces", "shWorkspaceLook")),
  ];
}
