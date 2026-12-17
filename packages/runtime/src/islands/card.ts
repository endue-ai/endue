/**
 * An island's card (ADR 0800): the request, how it stands as the task panel's mark and one
 * sentence, how far her plan is, and a row per piece of work: whose it is, what it does now, how
 * it stands, and a button that opens its window. The request is a button that brings the island
 * into sight. A card whose work ended can be put away. Rows that wait for the person come first,
 * then those at work; past `rows` of them the card says how many more there are. The card draws
 * what `model.ts` worked out and holds no state: `Islands.ts` places it and hears its presses by
 * `data-act`.
 */
import type { Language } from "@endue-ai/bridge";
import { appIcon } from "../shell/app-icons";
import { type Child, h } from "../shell/dom";
import { icon } from "../shell/icons";
import { localMark } from "../shell/marks";
import { isLocalAgent } from "../system/local-ids";
import { type IslandsCopyKey, islandsText } from "./copy";
import type { Island, IslandRow, IslandStatus, RowState } from "./model";

/** The desk's own tools answer as this provider: they show the wrench. */
const DESK = "desk";

const STATE: Record<RowState, IslandsCopyKey> = {
  working: "stateWorking",
  waiting: "stateWaiting",
  queued: "stateQueued",
  done: "stateDone",
  failed: "stateFailed",
  stopped: "stateStopped",
};

/** The order a card lists its rows in: what waits for the person, what works, then the rest. */
const FIRST: RowState[] = ["waiting", "working", "queued", "failed", "stopped", "done"];

/** Whose a row is: an app's icon, a window's panel, the program's mark of a local agent. */
function whoMark(row: IslandRow): Child {
  if (row.kind === "app")
    return icon(row.provider === DESK ? "wrench" : appIcon(row.provider ?? ""), 12);
  if (row.kind === "window") return icon("panel", 12);
  return row.agent && isLocalAgent(row.agent) ? localMark(row.agent, 12) : icon("user", 12);
}

/** How a row stands: the star while it works, a warning dot while it waits for the person. */
function stateMark(lang: Language, state: RowState): Child {
  const label = islandsText(lang, STATE[state]);
  const inner =
    state === "working"
      ? h("span", { class: "task-mark", "data-state": "working" })
      : state === "waiting"
        ? h("span", { class: "task-mark", "data-state": "needs" })
        : state === "done"
          ? icon("check", 12)
          : state === "failed"
            ? icon("close", 12)
            : state === "stopped"
              ? icon("minus", 12)
              : null;
  return h(
    "span",
    {
      class: "island-row-state",
      "data-state": state,
      role: "img",
      "aria-label": label,
      title: label,
    },
    inner,
  );
}

/** An island's state, as the task panel marks a task's (`shell/task-marks.ts`). */
function statusMark(status: IslandStatus): Child {
  const inner =
    status === "running"
      ? h("span", { class: "task-mark", "data-state": "working" })
      : status === "done"
        ? icon("check", 12)
        : status === "failed"
          ? icon("close", 12)
          : status === "stopped"
            ? icon("minus", 12)
            : null;
  return h("span", { class: "task-status", "data-status": status, "aria-hidden": "true" }, inner);
}

function rowOf(lang: Language, island: Island, row: IslandRow): HTMLElement {
  const opens = row.windows.length > 0 || !!row.view;
  const name = `${row.who}: ${islandsText(lang, "open")}`;
  return h(
    "li",
    { class: "island-row", "data-state": row.state, "data-row": row.key },
    h("span", { class: "island-row-who-mark", "aria-hidden": "true" }, whoMark(row)),
    h(
      "span",
      { class: "island-row-text" },
      h("span", { class: "island-row-who" }, row.who),
      row.what ? h("span", { class: "island-row-what", title: row.what }, row.what) : null,
    ),
    stateMark(lang, row.state),
    opens
      ? h(
          "button",
          {
            class: "icon-button island-row-open",
            type: "button",
            title: name,
            "aria-label": name,
            "data-act": "open",
            "data-line": island.line,
            "data-row": row.key,
            "data-key": `island-open-${island.line}-${row.key}`,
          },
          icon("pop-out", 14),
        )
      : null,
  );
}

/** What a card says of `island`, at most `rows` rows of it. */
export function cardOf(lang: Language, island: Island, rows: number): Child[] {
  const listed = [...island.rows].sort((a, b) => FIRST.indexOf(a.state) - FIRST.indexOf(b.state));
  const shown = listed.slice(0, rows);
  const more = listed.length - shown.length;
  const { summary, progress } = island;
  const ended = island.group === "ended";
  const meta = [
    islandsText(lang, "number", { n: island.n }),
    ...(island.windows.length ? [islandsText(lang, "windows", { n: island.windows.length })] : []),
  ].join(" · ");
  return [
    h(
      "div",
      { class: "island-head" },
      statusMark(island.status),
      h(
        "button",
        {
          class: "btn island-title",
          type: "button",
          title: islandsText(lang, "go"),
          "data-act": "go",
          "data-line": island.line,
          "data-key": `island-go-${island.line}`,
        },
        h("span", { class: "island-title-text" }, island.title),
      ),
      ended
        ? h(
            "button",
            {
              class: "icon-button island-dismiss",
              type: "button",
              title: islandsText(lang, "dismiss"),
              "aria-label": islandsText(lang, "dismiss"),
              "data-act": "dismiss",
              "data-line": island.line,
              "data-key": `island-dismiss-${island.line}`,
            },
            icon("close", 12),
          )
        : null,
    ),
    h("span", { class: "island-meta" }, meta),
    h(
      "p",
      { class: "island-summary", ...(summary.tone ? { "data-tone": summary.tone } : {}) },
      summary.working ? h("span", { class: "task-mark", "data-state": "working" }) : null,
      h("span", { class: "island-summary-text" }, summary.text),
    ),
    progress
      ? h("progress", {
          class: "desk-progress island-progress",
          max: progress.total,
          value: progress.done,
          "aria-label": islandsText(lang, "progress", progress),
          title: islandsText(lang, "progress", progress),
        })
      : null,
    shown.length
      ? h("ul", { class: "island-rows" }, ...shown.map((row) => rowOf(lang, island, row)))
      : null,
    more > 0 ? h("span", { class: "island-more" }, islandsText(lang, "more", { n: more })) : null,
  ];
}

/** The button back to the person's own work, shown while they are at an island. */
export function homeButton(lang: Language): HTMLElement {
  return h(
    "button",
    {
      class: "btn btn-outline btn-xs island-home",
      type: "button",
      title: islandsText(lang, "home"),
      "data-act": "home",
      "data-key": "island-home",
    },
    icon("arrow-left", 12),
    islandsText(lang, "homeShort"),
  );
}
