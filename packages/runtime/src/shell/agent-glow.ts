/**
 * The windows an agent at work uses glow softly in the agents' colour (ADR 0775), as the windows
 * Eris uses glow in her gold (`eris/visiting.ts`, ADR 0271): each window it looks at while it works
 * (`agentLooksAt`), which is the window its work shows in and, for an agent program, the Git and
 * terminal windows on its run's folder (JN-06). They keep their own account (`agentWindows`), so
 * nothing that reads where Eris is takes them for hers; the compositor draws both, hers over an
 * agent's where one window is lit by both. A window comes up as the agent starts and goes as it
 * stops; the window the person is using glows only faintly, and the strength of her work display
 * caps it as it caps hers (ADR 0767).
 */
import { visitingOf } from "../eris/visiting";
import { agentLooksAt, talkableAgents } from "./agent-ref";
import type { ShellCtx } from "./context";
import type { DeskState } from "./state";

/** How brightly a window an agent uses glows: softly, under hers at full. */
export const AGENT_GLOW = 0.6;

/** The windows the agents at work use now, on the desktop in front. */
export function agentWindowsOf(s: DeskState): string[] {
  const windows = new Set<string>();
  for (const ref of talkableAgents(s)) for (const id of agentLooksAt(s, ref)) windows.add(id);
  return [...windows].sort();
}

/** Keep the windows the agents use lit; returns what stops it and puts out what it lit. */
export function mountAgentGlow(ctx: ShellCtx): () => void {
  const visiting = visitingOf(ctx, "agent");
  const lit = new Map<string, () => void>();
  const light = () => {
    const now = new Set(agentWindowsOf(ctx.store.get()));
    for (const [id, leave] of lit) {
      if (now.has(id)) continue;
      leave();
      lit.delete(id);
    }
    for (const id of now) if (!lit.has(id)) lit.set(id, visiting.enter(id, AGENT_GLOW));
  };
  const off = ctx.store.watch(
    (s) => [
      s.wm.windows,
      s.desktop,
      s.localAgents,
      s.localRuns.map((r) => [r.agent, r.state]),
      s.windowFolders,
      s.agents,
      s.tasks.map((t) => [t.targetAgentId, t.status]),
      s.endue.state,
      s.endue.agents,
      s.endue.conversations.map((c) => [c.agentId, c.activity]),
    ],
    light,
  );
  light();
  return () => {
    off();
    for (const leave of lit.values()) leave();
    lit.clear();
  };
}
