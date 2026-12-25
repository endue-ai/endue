/**
 * How Eris works in a folder, chosen in one place over the talk line (ADR 0892): the folder, what
 * she may do in it, when she asks, the model that answers and what she runs now. It opens from the
 * chip or `desk.eris.folder`, in the tray where the line's list opens, and closes when the person
 * writes, presses Escape, goes elsewhere or has chosen a folder.
 */
import type { WorkAccess, WorkFolder } from "@endue-ai/bridge";
import { ERIS_APPROVALS } from "../core/defaults";
import { MODEL } from "../eris/model";
import { failureLine } from "../failure";
import { settingsText } from "../settings-ui/copy";
import type { ShellCtx } from "../shell/context";
import { type Child, h, listen, render } from "../shell/dom";
import { icon } from "../shell/icons";
import { brainSaid } from "../system/account-brain";
import { PANEL } from "./chip";
import { type WorkKey, workText } from "./copy";
import { WORK_RULES } from "./settings";
import { workFor } from "./state";

const ACCESSES: readonly WorkAccess[] = ["read", "edit"];
/** Each approval level, with the words Settings has for it. */
const LEVELS = {
  important: "erisApprovalsImportant",
  every: "erisApprovalsEvery",
  never: "erisApprovalsNever",
} as const;
type Level = keyof typeof LEVELS;

/** Mount the panel; `back` puts the caret in the line again. */
export function workPanel(ctx: ShellCtx, back: () => void) {
  const work = workFor(ctx.store);
  const { settings, commands } = ctx.runtime;
  const tr = (key: WorkKey, params?: Record<string, string | number>) =>
    workText(ctx.store.get().lang, key, params);
  const el = h("section", { class: "work-panel", id: PANEL, tabindex: "-1", hidden: true });
  const showing = () => ctx.store.get().popover === "work";
  const close = () => {
    if (showing()) ctx.store.set({ popover: null });
  };
  /** Given a folder, the person goes on to say what to do in it. */
  const chosen = (given: boolean) => {
    if (!given) return;
    close();
    back();
  };

  const place = (folder: WorkFolder) => [folder.path, folder.branch].filter(Boolean).join(" · ");
  const button = (key: string, text: string, run: () => void, look = "btn-outline") =>
    h(
      "button",
      { class: `btn btn-xs ${look}`.trim(), type: "button", "data-key": key, onClick: run },
      text,
    );
  const hint = (text: string) => h("p", { class: "work-hint" }, text);
  const part = (title: string, ...children: Child[]) =>
    h("div", { class: "work-part" }, h("div", { class: "work-part-title" }, title), ...children);

  const theFolder = (): Child[] => {
    const { folder, trouble } = work.now();
    return [
      folder
        ? h(
            "div",
            { class: "work-folder" },
            icon("folder", 16),
            h(
              "div",
              { class: "work-folder-said" },
              h("strong", {}, folder.name),
              h("span", { class: "work-muted", title: folder.path }, place(folder)),
            ),
            button("work-end", tr("panel.clear"), () => void work.end()),
          )
        : h("p", { class: "work-lead" }, tr("panel.none")),
      folder?.missing ? failureLine({ text: tr("panel.missing"), tone: "attention" }) : null,
      trouble ? failureLine({ text: tr(`panel.${trouble}`) }) : null,
    ];
  };

  const others = (): Child[] => {
    const { folder, recent } = work.now();
    const before = recent.filter((one) => one.path !== folder?.path);
    return [
      before.length > 0 &&
        part(
          tr("panel.recent"),
          h(
            "div",
            { class: "work-recent" },
            before.map((one) =>
              h(
                "button",
                {
                  class: "menu-item work-recent-item",
                  type: "button",
                  title: one.path,
                  "data-key": `work-recent-${one.path}`,
                  onClick: () => void work.give(one.path).then(chosen),
                },
                h("span", { class: "work-recent-name" }, one.name),
                h("span", { class: "work-muted" }, place(one)),
              ),
            ),
          ),
        ),
      button(
        "work-choose",
        tr(folder ? "panel.another" : "panel.choose"),
        () => void work.choose().then(chosen),
        folder || before.length > 0 ? "btn-outline" : "btn-primary",
      ),
    ];
  };

  const allowed = (): Child => {
    const { access, confined } = work.now();
    return part(
      tr("access.label"),
      h(
        "div",
        { class: "segmented", role: "radiogroup", "aria-label": tr("access.label") },
        ACCESSES.map((one) =>
          h(
            "button",
            {
              class: `segment${access === one ? " is-selected" : ""}`,
              type: "button",
              role: "radio",
              "aria-checked": String(access === one),
              "data-key": `work-access-${one}`,
              onClick: () => void work.allow(one),
            },
            tr(`access.${one}`),
          ),
        ),
      ),
      hint(
        access === "read"
          ? tr("access.readMeans")
          : `${tr("access.editMeans")} ${tr(confined ? "access.confined" : "access.free")}`,
      ),
    );
  };

  const asking = (): Child => {
    const { lang } = ctx.store.get();
    const kept = settings.get<unknown>(ERIS_APPROVALS);
    const level: Level = kept === "every" || kept === "never" ? kept : "important";
    const title = settingsText(lang, "erisApprovalsLevel");
    const choice = h(
      "select",
      {
        class: "input desk-select",
        "aria-label": title,
        "data-key": "work-asks",
        onChange: () => settings.set(ERIS_APPROVALS, choice.value),
      },
      Object.entries(LEVELS).map(([value, words]) =>
        h("option", { value }, settingsText(lang, words)),
      ),
    );
    choice.value = level;
    return h(
      "div",
      { class: "work-part" },
      h("div", { class: "work-row" }, h("span", { class: "work-part-title" }, title), choice),
      hint(tr(`asks.${level}`)),
    );
  };

  const model = (): Child =>
    h(
      "div",
      { class: "work-row" },
      h("span", { class: "work-part-title" }, tr("panel.brain")),
      h("span", { class: "work-value" }, brainSaid(ctx, ctx.store.get()).label),
      button("work-brain", tr("panel.change"), () => void commands.run(MODEL)),
    );

  const running = (): Child => {
    const { runs } = work.now();
    if (runs.length === 0) return null;
    const row = (run: (typeof runs)[number]) =>
      h(
        "li",
        { class: "work-row" },
        h("code", { class: "work-command", title: `${run.command}\n${run.folder}` }, run.command),
        h(
          "button",
          {
            class: "btn btn-xs btn-outline",
            type: "button",
            "aria-label": tr("panel.stopRun", { command: run.command }),
            "data-key": `work-stop-${run.runId}`,
            onClick: () => void work.stop(run.runId),
          },
          tr("panel.stop"),
        ),
      );
    return part(tr("panel.runs"), h("ul", { class: "work-runs" }, runs.map(row)));
  };

  const last = (): Child => {
    const { folder } = work.now();
    const keep = h("input", {
      class: "desk-check",
      type: "checkbox",
      "data-key": "work-keep",
      onChange: () => folder && void work.give(folder.path, { keep: keep.checked }),
    });
    keep.checked = folder?.kept === true;
    return h(
      "div",
      { class: "work-row work-last" },
      folder ? h("label", { class: "work-keep" }, keep, tr("panel.keep")) : h("span", {}),
      button(
        "work-settings",
        tr("panel.settings"),
        () => {
          close();
          void commands.run("desk.settings.open", {
            section: "voice",
            tab: "work",
            row: WORK_RULES,
          });
        },
        "",
      ),
    );
  };

  /**
   * Draw it; whether it shows. The line draws often, on a pointer going down too: only news makes
   * the parts anew, or a press would lose its button before it ends. Closed, it holds nothing.
   */
  let drawn = "";
  const here = () => el.contains(el.ownerDocument.activeElement);
  const enter = () => (el.querySelector<HTMLElement>("button, select") ?? el).focus();
  const draw = (shown: boolean): boolean => {
    const open = shown && showing();
    el.hidden = !open;
    const s = ctx.store.get();
    const asks = settings.get<unknown>(ERIS_APPROVALS);
    const news = open ? JSON.stringify([s.lang, work.now(), asks, brainSaid(ctx, s).label]) : "";
    if (news === drawn) return open;
    drawn = news;
    el.setAttribute("aria-label", tr("chip.none"));
    const held = here();
    render(el, () =>
      open ? [theFolder(), others(), allowed(), asking(), model(), running(), last()] : [],
    );
    // The part that held the keyboard may be gone with what it stood for (Stop working here).
    if (open && held && !here()) enter();
    return open;
  };
  const offs = [
    settings.onChange((keys) => {
      if (keys.includes(ERIS_APPROVALS)) draw(!el.hidden);
    }),
    listen(el, "keydown", (e) => {
      if ((e as KeyboardEvent).key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      close();
      back();
    }),
  ];
  return {
    el,
    draw,
    close,
    /** Opened, it takes the keyboard, on the first thing to choose. */
    enter,
    dispose: () => {
      for (const off of offs) off();
    },
  };
}
