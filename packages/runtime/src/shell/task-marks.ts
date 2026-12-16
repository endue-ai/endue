/**
 * The marks of a task's head in the task panel (ADR 0769): its state on the time line (a half-filled
 * warning ring while it waits for the person, the star while she is at it, a dotted info ring while
 * other agents carry its work, a check, a cross or a dash once it ended) and, after its request, the
 * icons of where it went: each app's own icon from the set (`app-icons.ts`), the wrench for the
 * desk's own tools, a window's panel, the program's mark of a local agent, a person for an endue
 * agent. A place that waits for the person or failed carries the
 * status dot of its tone.
 */
import type { Helper } from "../eris/delegation";
import type { ErisTask } from "../eris/tasks";
import type { Row } from "../eris/turn-model";
import { isLocalAgent } from "../system/local-ids";
import { appIcon } from "./app-icons";
import { type Child, h } from "./dom";
import { icon } from "./icons";
import { localMark } from "./marks";
import { asksPerson, busy, type Group } from "./task-detail";

/** The most places a head shows. */
export const PLACES_MAX = 4;
/** The desk's own tools answer as this provider: they show the wrench. */
const DESK = "desk";

/** A task's state on the time line, by the group it is listed in and how it ended. */
export function statusMark(t: ErisTask, group: Group, queued = false): Child {
  // A task that waits its turn in its line (ADR 0779) is an empty ring: only work moves the star.
  const status = queued
    ? "queued"
    : group === "ended"
      ? t.state === "running" || t.state === "waiting"
        ? "done"
        : t.state
      : group;
  const inner =
    status === "running"
      ? h("span", { class: "task-mark", "data-state": "working" })
      : status === "done"
        ? icon("check", 10)
        : status === "failed"
          ? icon("close", 10)
          : status === "stopped"
            ? icon("minus", 10)
            : null;
  return h("span", { class: "task-status", "data-status": status, "aria-hidden": "true" }, inner);
}

interface Place {
  key: string;
  name: string;
  mark: () => Child;
  tone?: "warning" | "danger";
}

const agentMark = (agent: string | undefined) => () =>
  agent && isLocalAgent(agent) ? localMark(agent, 12) : icon("user", 12);

function rowPlace(row: Row): Place {
  const tone = row.state === "needs" ? "warning" : row.state === "failed" ? "danger" : undefined;
  const provider = row.key.slice("app:".length);
  const mark =
    row.kind === "app"
      ? () => icon(provider === DESK ? "wrench" : appIcon(provider), 12)
      : row.kind === "window"
        ? () => icon("panel", 12)
        : agentMark(row.agent);
  return { key: row.key, name: row.name, mark, ...(tone ? { tone } : {}) };
}

function helperPlace(r: Helper): Place {
  const tone = asksPerson(r) ? "warning" : r.state === "failed" ? "danger" : undefined;
  const local = r.source === "local" && isLocalAgent(r.agent);
  return {
    key: `${local ? "agent" : "endue"}:${r.agent}`,
    name: r.name,
    mark: agentMark(local ? r.agent : undefined),
    ...(tone ? { tone } : {}),
  };
}

/** The icons of where `t` went, in the order it went there, its handed work after. */
export function placeIcons(t: ErisTask, handed: readonly Helper[]): Child {
  const all = [...(t.steps ?? []).map(rowPlace), ...handed.map(helperPlace)];
  // One icon a place: the one that waits or failed says so.
  const places = new Map<string, Place>();
  for (const p of all) {
    const had = places.get(p.key);
    if (!had || (p.tone && !had.tone)) places.set(p.key, p);
  }
  const shown = [...places.values()].slice(0, PLACES_MAX);
  if (!shown.length) return null;
  return h(
    "span",
    { class: "task-icons" },
    ...shown.map((p) =>
      h(
        "span",
        { class: "task-icon", "data-tone": p.tone ?? null, title: p.name, "aria-hidden": "true" },
        p.mark(),
      ),
    ),
  );
}

/** Whether `t`'s time keeps moving: it is open, or its handed work runs or waits. */
export const ticking = (t: ErisTask, handed: readonly Helper[]) =>
  t.state === "running" || t.state === "waiting" || handed.some((r) => busy(r) || asksPerson(r));
