/**
 * The work in a desktop, as its segment at the top right says it (issue 1774), worked out from what
 * the store already keeps. A line of her work (ADR 0779) counts in the desktop its island lies on
 * (ADR 0800) and in every desktop that holds a window it opened; a line with neither belongs to no
 * desktop. A line that waits for the person counts as waiting, as the task panel counts it; one of
 * its tasks still running is Eris at work, and work it handed off that still goes is its agent at
 * work. An agent at work on its own counts where its window is, and one that asks the person
 * there waits. Each agent counts once, Eris first. A line the person put away and work that ended
 * count nowhere. Pure.
 */
import { busy, handedOf } from "../eris/handed";
import { lineOf, linesIn } from "../eris/task-lines";
import { agentLabel, agentPresence, talkableAgents, windowShowing } from "../shell/agent-ref";
import type { DeskState } from "../shell/state";
import { asksPerson, lineGroupOf, type Tr } from "../shell/task-detail";
import { ENDUE_AGENT_VIEW } from "../system/endue-ids";
import { LOCAL_VIEW } from "../system/local-ids";

/** Who a dot stands for: what waits for the person, Eris, or an agent. */
export type WorkWho = "you" | "eris" | "agent";

export interface Worker {
  /** `eris`, or the view that opens the agent's window. */
  key: string;
  who: Exclude<WorkWho, "you">;
  name: string;
}

export interface DesktopWork {
  /** How much there waits for the person: lines of her work, and agents that ask on their own. */
  waiting: number;
  /** Who works there now, Eris first, each once. */
  working: Worker[];
}

/** The dots a segment shows at most. */
export const MAX_DOTS = 3;

/** A dot's classes, the shell kit's (`shell.css`): the warning tone, her gold, the agents' blue. */
export const DOT_CLASS: Record<WorkWho, string> = {
  you: "dot dot-warning work-dot",
  eris: "dot work-dot",
  agent: "dot dot-info work-dot",
};

const viewOf = (h: { source: string; agent: string }) =>
  `${h.source === "local" ? LOCAL_VIEW : ENDUE_AGENT_VIEW}${h.agent}`;

/** The work in `desktop` now. */
export function workIn(s: DeskState, desktop: string): DesktopWork {
  const inside = new Set((s.wm.windows[desktop] ?? []).map((w) => w.id));
  const agents = new Map<string, string>();
  /** The agents whose question a line of her work already counts. */
  const asked = new Set<string>();
  let waiting = 0;
  let eris = false;
  for (const line of linesIn(s.erisTasks)) {
    const first = line[0];
    if (!first) continue;
    const id = lineOf(first);
    if (s.islands.gone.includes(id)) continue;
    const here =
      s.islands.places[id]?.desktop === desktop ||
      Object.entries(s.islands.owned).some(([window, o]) => o.line === id && inside.has(window));
    if (!here) continue;
    if (lineGroupOf(line, s.helpers) === "waiting") waiting += 1;
    if (line.some((t) => t.state === "running")) eris = true;
    for (const h of line.flatMap((t) => handedOf(t, s.helpers))) {
      if (asksPerson(h)) asked.add(viewOf(h));
      else if (busy(h) && !agents.has(viewOf(h))) agents.set(viewOf(h), h.name);
    }
  }
  for (const ref of talkableAgents(s)) {
    const presence = agentPresence(s, ref);
    if (presence === "idle") continue;
    const window = windowShowing(s, ref.view);
    if (!window || !inside.has(window)) continue;
    if (presence === "waiting") waiting += asked.has(ref.view) ? 0 : 1;
    else if (!agents.has(ref.view)) agents.set(ref.view, agentLabel(s, ref));
  }
  return {
    waiting,
    working: [
      ...(eris ? [{ key: "eris", who: "eris" as const, name: "Eris" }] : []),
      ...[...agents].map(([key, name]) => ({ key, who: "agent" as const, name })),
    ],
  };
}

/** Whether anything works or waits there. */
export const hasWork = (w: DesktopWork): boolean => w.waiting > 0 || w.working.length > 0;

/** The dots of a segment: the warning dot first while anything waits, then who works, three at most. */
export function workDots(w: DesktopWork): WorkWho[] {
  const dots: WorkWho[] = [
    ...(w.waiting ? (["you"] as const) : []),
    ...w.working.map((x) => x.who),
  ];
  return dots.slice(0, MAX_DOTS);
}

/** "2 at work · 1 need you", in the task panel's words; empty with no work. */
export function workWords(tr: Tr, w: DesktopWork): string {
  return [
    w.working.length ? tr("taskCount", { n: w.working.length }) : "",
    w.waiting ? tr("taskHeadWaiting", { n: w.waiting }) : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
