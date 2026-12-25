/**
 * An agent's routines changed from the side of its window, as endue.ai's routine list changes them
 * (ADR 0753): each routine's switch turns it on or pauses it (a one-time one has none, as endue.ai
 * gives it none); Run now starts one run and says when endue AI would not (a one-time schedule, a run
 * still going, a run a moment ago); Delete asks first, with endue.ai's words, then deletes it. A
 * routine's name opens its page on endue.ai, and New routine opens the page that makes one: its
 * prompt, schedule and webhook are written there. On a host without the changes the rows only read.
 */

import type { StudioRoutine } from "@endue-ai/bridge";
import type { StudioSideBridge } from "../../../bridge/types";
import type { ShellCtx } from "../../../shell/context";
import type { Lang } from "../../../shell/copy";
import { type Child, h } from "../../../shell/dom";
import { icon } from "../../../shell/icons";
import type { Press } from "../../../system/endue-open";
import type { EndueKey } from "../copy";
import { endueText } from "../copy";
import { text } from "../parts";
import { when } from "./model";
import type { List } from "./side-lists";

/** What the last change to a routine came to, when it says something. */
export type RoutineNote =
  | "sideRunStarted"
  | "sideRunOverlap"
  | "sideRunSoon"
  | "sideRunUnavailable"
  | "sideRunNotStarted"
  | "sidePauseFailed"
  | "sideResumeFailed"
  | "sideDeleteFailed";

export interface RoutineEdits {
  /** The routine a change is on its way for. */
  busy?: string;
  /** The routine whose deletion is being asked. */
  asking?: string;
  note?: { id: string; key: RoutineNote };
}

export interface RoutineChanges {
  /** Whether the host changes routines; else the rows only read. */
  readonly on: boolean;
  state(): RoutineEdits;
  /** Turn a routine on, or pause it. */
  toggle(r: StudioRoutine): Promise<void>;
  run(routineId: string): Promise<void>;
  /** Ask to delete a routine, or stop asking (undefined). */
  ask(routineId: string | undefined): void;
  remove(routineId: string): Promise<void>;
}

/** What starts a routine, in a sentence: the schedule as endue AI words it, a webhook, an event. */
export function routineStarts(lang: Lang, r: StudioRoutine): string {
  switch (r.trigger.kind) {
    case "webhook":
      return endueText(lang, "sideRoutineWebhook");
    case "event":
      return endueText(lang, "sideRoutineEvent");
    default:
      return r.trigger.text || endueText(lang, "sideRoutineSchedule");
  }
}

/** When a routine last ran and how that ended, or that it has not run yet. */
export function routineRan(lang: Lang, r: StudioRoutine, at: number): string {
  if (!r.lastRunAt) return endueText(lang, "sideRoutineNever");
  const status = r.lastRunStatus ?? "";
  const how =
    status === "completed"
      ? endueText(lang, "sideRunCompleted")
      : status === "failed"
        ? endueText(lang, "sideRunFailed")
        : status === "running"
          ? endueText(lang, "sideRunRunning")
          : endueText(lang, "sideRunOther", { status });
  return endueText(lang, "sideRoutineRan", { when: when(lang, r.lastRunAt, at), how });
}

const codeOf = (reason: unknown) => (reason as { code?: unknown } | null)?.code;

export function routineChanges(
  bridge: StudioSideBridge | undefined,
  host: {
    /** A routine as endue AI now holds it. */
    replaced(r: StudioRoutine): void;
    /** Read the routines again. */
    reread(): void;
    changed(): void;
  },
): RoutineChanges {
  let s: RoutineEdits = {};
  const set = (next: RoutineEdits) => {
    s = next;
    host.changed();
  };
  const say = (id: string, key: RoutineNote) => set({ note: { id, key } });
  const turn = bridge?.setRoutine;
  const start = bridge?.runRoutine;
  const drop = bridge?.removeRoutine;
  return {
    on: !!(turn && start && drop),
    state: () => s,
    async toggle(r) {
      if (!turn || s.busy) return;
      set({ busy: r.id });
      try {
        host.replaced(await turn(r.id, !r.enabled));
        set({});
      } catch {
        say(r.id, r.enabled ? "sidePauseFailed" : "sideResumeFailed");
      }
    },
    async run(id) {
      if (!start || s.busy) return;
      set({ busy: id });
      try {
        const answer = await start(id);
        const refused: Record<string, RoutineNote> = {
          one_time: "sideRunUnavailable",
          overlap: "sideRunOverlap",
          soon: "sideRunSoon",
        };
        say(
          id,
          answer.refused ? (refused[answer.refused] ?? "sideRunNotStarted") : "sideRunStarted",
        );
        if (!answer.refused) host.reread();
      } catch (reason) {
        say(id, codeOf(reason) === "not_found" ? "sideRunUnavailable" : "sideRunNotStarted");
      }
    },
    ask: (id) => set(id ? { asking: id } : {}),
    async remove(id) {
      if (!drop || s.busy) return;
      set({ busy: id, asking: id });
      try {
        await drop(id);
        set({});
        host.reread();
      } catch {
        say(id, "sideDeleteFailed");
      }
    },
  };
}

export interface RoutinesPanel {
  routines: List<StudioRoutine>;
  changes: RoutineChanges;
  /** Open a routine's page on endue.ai, or the routines page where one is made. */
  open?(routineId?: string, press?: Press): void;
}

function routineRow(ctx: ShellCtx, r: StudioRoutine, o: RoutinesPanel): HTMLElement {
  const lang = ctx.store.get().lang;
  const t = (key: EndueKey, vars?: Record<string, string | number>) => text(ctx, key, vars);
  const c = o.changes;
  const s = c.state();
  const busy = s.busy === r.id;
  const note = s.note?.id === r.id ? s.note.key : undefined;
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
  const name = o.open
    ? h(
        "button",
        {
          class: "menu-item thread-routine-name",
          type: "button",
          title: t("sideRoutineOpen"),
          "data-action": "routine-open",
          onClick: (e: MouseEvent) => o.open?.(r.id, e),
        },
        r.name,
        icon("pop-out", 12),
      )
    : h("span", { class: "thread-side-title" }, r.name);
  const state =
    c.on && !r.oneTime
      ? h(
          "label",
          { class: "thread-routine-switch" },
          h("input", {
            class: "desk-check",
            type: "checkbox",
            role: "switch",
            checked: r.enabled,
            "aria-label": t("sideRoutineSwitch", { name: r.name }),
            "data-switch": r.id,
            ...(s.busy ? { disabled: true } : {}),
            onChange: () => void c.toggle(r),
          }),
          h("span", { "aria-hidden": "true" }, t(r.enabled ? "sideRoutineOn" : "sideRoutineOff")),
        )
      : h(
          "span",
          { class: `tag thread-routine-state${r.enabled ? " is-on" : ""}` },
          t(r.enabled ? "sideRoutineOn" : "sideRoutineOff"),
        );
  const asking = s.asking === r.id;
  const failed = note && note !== "sideRunStarted";
  return h(
    "li",
    { class: "thread-panel-row thread-routine", "data-routine": r.id, "aria-busy": String(busy) },
    h(
      "div",
      { class: "thread-routine-main" },
      h(
        "span",
        { class: "thread-side-text" },
        name,
        h("span", { class: "thread-panel-sub", "data-starts": "true" }, routineStarts(lang, r)),
        h("span", { class: "thread-panel-sub" }, routineRan(lang, r, ctx.wall())),
      ),
      h(
        "span",
        { class: "thread-routine-actions" },
        state,
        c.on && !asking ? button("routine-run", "sideRoutineRun", () => void c.run(r.id)) : null,
        c.on && !asking ? button("routine-delete", "sideRoutineDelete", () => c.ask(r.id)) : null,
      ),
    ),
    asking
      ? h(
          "div",
          { class: "thread-routine-ask", role: "group", "data-asking": r.id },
          h("p", {}, t("sideRoutineDeleteAsk", { name: r.name })),
          button("routine-keep", "sideRoutineKeep", () => c.ask(undefined)),
          button(
            "routine-delete-yes",
            "sideRoutineDelete",
            () => void c.remove(r.id),
            " btn-danger",
          ),
        )
      : null,
    note
      ? h(
          "p",
          { class: "thread-note", role: failed ? "alert" : "status", "data-note": note },
          t(note),
        )
      : null,
  );
}

/** The Routines list in the thread's place: how many are on and paused, New routine, the rows. */
export function routinesPanel(ctx: ShellCtx, o: RoutinesPanel): Child[] {
  const items = o.routines.items;
  const on = items.filter((r) => r.enabled).length;
  return [
    h(
      "div",
      { class: "thread-routines-head" },
      o.routines.state === "read" && items.length
        ? h(
            "span",
            { class: "thread-panel-sub", "data-summary": "" },
            text(ctx, "sideRoutinesSummary", { on, paused: items.length - on }),
          )
        : null,
      o.open
        ? h(
            "button",
            {
              class: "btn btn-xs",
              type: "button",
              "data-action": "routine-new",
              onClick: (e: MouseEvent) => o.open?.(undefined, e),
            },
            icon("plus", 12),
            text(ctx, "sideRoutineNew"),
          )
        : null,
    ),
    h(
      "ul",
      { class: "thread-panel-list", "data-list": "routines" },
      items.map((r) => routineRow(ctx, r, o)),
    ),
  ];
}
