/**
 * An agent the talk line can go to (ADR 0460), named by the view that opens its window: a local
 * agent's screen `local:<id>` (ADR 0110), an agent of the space's directory `agent:<id>`, or an
 * endue agent `endue-agent:<id>` (ADR 0129). What it is called, its face, whether it works now, the
 * windows it looks at while it works, and how its window opens. Eris is none of these: she is the
 * talk line's own, and `null` stands for her where a view would.
 */
import type { LocalAgentId } from "@endue-ai/bridge";
import { initialOf } from "../surface/endue/model";
import { tabsOf } from "../surface/tree";
import { agentName, loadCard, presenceOf, selectAgent, spaceAgents } from "../system/agents";
import { openEndueAgent } from "../system/endue";
import { ENDUE_AGENT_VIEW, enduePresence, facePicture, listedAgents } from "../system/endue-ids";
import { isRunning, localPresence, selectLocalAgent } from "../system/local-agents";
import { isLocalAgent, LOCAL_VIEW, localName } from "../system/local-ids";
import { type Ctx, desktopId } from "./actions";
import { h } from "./dom";
import { localMark } from "./marks";
import type { DeskState } from "./state";
import { runFolders, windowsOnFolder } from "./window-folders";

export type AgentKind = "local" | "directory" | "endue";
export interface AgentRef {
  kind: AgentKind;
  id: string;
  view: string;
}

const DIRECTORY_VIEW = "agent:";

/** The agent a view opens, if it is an agent's. */
export function agentOfView(view: string | null | undefined): AgentRef | undefined {
  if (!view) return undefined;
  // Read here, not when the module loads: the shell's modules import each other.
  const prefixes: [string, AgentKind][] = [
    [LOCAL_VIEW, "local"],
    [ENDUE_AGENT_VIEW, "endue"],
    [DIRECTORY_VIEW, "directory"],
  ];
  for (const [prefix, kind] of prefixes) {
    const id = view.startsWith(prefix) ? view.slice(prefix.length) : "";
    if (id) return { kind, id, view };
  }
  return undefined;
}

/** Whether the desk lists the agent now: a local agent found, or an agent of the bar's list. */
export function knownAgent(s: DeskState, ref: AgentRef): boolean {
  if (ref.kind === "local") return s.localAgents.some((a) => a.id === ref.id);
  if (ref.kind === "endue") return s.endue.agents.some((a) => a.id === ref.id);
  return s.agents.some((a) => a.id === ref.id);
}

/** The agents the talk line can go to, in the agent bar's order (SideBar.ts). */
export function talkableAgents(s: DeskState): AgentRef[] {
  const local = s.localAgents.map((a) => ({
    kind: "local" as const,
    id: a.id,
    view: `${LOCAL_VIEW}${a.id}`,
  }));
  const rest =
    s.endue.state === "off"
      ? spaceAgents(s).map((a) => ({
          kind: "directory" as const,
          id: a.id,
          view: `${DIRECTORY_VIEW}${a.id}`,
        }))
      : listedAgents(s.endue.agents, s.endue.conversations).map(({ agent }) => ({
          kind: "endue" as const,
          id: agent.id,
          view: `${ENDUE_AGENT_VIEW}${agent.id}`,
        }));
  return [...local, ...rest];
}

export function agentLabel(s: DeskState, ref: AgentRef): string {
  if (ref.kind === "local") return localName(s.localAgents, ref.id);
  if (ref.kind === "endue") {
    const agent = s.endue.agents.find((a) => a.id === ref.id);
    return agent?.name || agent?.slug || ref.id;
  }
  return agentName(s, ref.id);
}

/** Its face: a program's mark (ADR 0232), the picture endue.ai shows, else its initial. */
export function agentFace(s: DeskState, ref: AgentRef, size = 20): Element {
  if (ref.kind === "local" && isLocalAgent(ref.id)) return localMark(ref.id as LocalAgentId, size);
  if (ref.kind === "endue") {
    const picture = facePicture(s.endue.pictures[ref.id]);
    if (picture)
      return h("img", { class: "avatar-face", src: picture, alt: "", draggable: "false" });
  }
  return h("span", { "aria-hidden": "true" }, initialOf(agentLabel(s, ref)));
}

export type AgentPresence = "working" | "waiting" | "idle";

/** Working while it runs something: a run, an A2A task, a conversation of endue's. */
export function agentPresence(s: DeskState, ref: AgentRef): AgentPresence {
  if (ref.kind === "local") return localPresence(ref.id, s.localRuns);
  if (ref.kind === "endue") {
    // It asks about a line the talk line sent it: it waits for the person (ADR 0797).
    if (s.agentSends?.some((x) => x.view === ref.view && x.state === "asks")) return "waiting";
    const agent = s.endue.agents.find((a) => a.id === ref.id);
    const presence = agent ? enduePresence(agent, s.endue.conversations) : "offline";
    return presence === "working" ? "working" : presence === "waiting" ? "waiting" : "idle";
  }
  const agent = s.agents.find((a) => a.id === ref.id);
  if (!agent) return "idle";
  const asked = s.tasks.some((t) => t.targetAgentId === ref.id && t.status === "input_required");
  const presence = presenceOf(agent, s.tasks);
  return presence === "working" ? "working" : asked ? "waiting" : "idle";
}

/** What it is doing now, in one line: its run's prompt or its conversation's title. */
export function agentDoing(s: DeskState, ref: AgentRef): string | undefined {
  if (ref.kind === "local")
    return s.localRuns.find((r) => r.agent === ref.id && isRunning(r))?.prompt;
  if (ref.kind === "endue")
    return s.endue.conversations.find((c) => c.agentId === ref.id && c.activity === "active")
      ?.title;
  return s.tasks.find((t) => t.targetAgentId === ref.id && t.status === "working")?.goal;
}

/** The window that shows surface `view`: one whose id it is, or one with a tab of it. */
export function windowShowing(s: DeskState, view: string): string | undefined {
  const all = Object.values(s.wm.windows).flat();
  return (all.find((w) => w.id === view) ?? all.find((w) => tabsOf(w).some((t) => t.view === view)))
    ?.id;
}

/**
 * The windows an agent looks at while it works, on the desktop in front: the window its work
 * shows in and, for an agent program, the Git and terminal windows on its run's folder (JN-06).
 * None while it does not work.
 */
export function agentLooksAt(s: DeskState, ref: AgentRef): string[] {
  if (agentPresence(s, ref) !== "working") return [];
  const window = windowShowing(s, ref.view);
  const here = s.wm.windows[desktopId(s)] ?? [];
  const own = window && here.some((w) => w.id === window) ? [window] : [];
  const folders = ref.kind === "local" ? windowsOnFolder(s, runFolders(s, ref.id)) : [];
  return [...new Set([...own, ...folders])];
}

/** Open the agent's window, as its row on the agent bar always has. */
export function openAgent(ctx: Ctx, ref: AgentRef): void {
  if (ref.kind === "local" && isLocalAgent(ref.id)) selectLocalAgent(ctx, ref.id);
  else if (ref.kind === "endue") openEndueAgent(ctx, ref.id);
  else if (ref.kind === "directory") selectAgent(ctx, ref.id);
}

/** A directory agent's card, read once it floats, as selecting it always read it. */
export function readAgent(ctx: Ctx, ref: AgentRef): void {
  if (ref.kind === "directory") {
    ctx.store.set({ agentId: ref.id });
    void loadCard(ctx, ref.id);
  }
}
