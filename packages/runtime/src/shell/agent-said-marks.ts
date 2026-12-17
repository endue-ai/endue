/**
 * Whether the person has seen an agent's latest answer, or put it away (ADR 0796). An answer not
 * yet seen keeps its whole bubble and a dot, on the bubble and on the agent's avatar in the agent
 * bar; once the pointer rests on it, keyboard focus reaches it or it is pressed, it is seen, and
 * its bubble folds to a small chip a moment after the pointer leaves; its close button puts it
 * away. A mark holds for one answer: the next one is new again.
 */
import { type AgentSaid, agentSaid } from "./agent-said";
import type { ShellCtx } from "./context";
import type { DeskState } from "./state";

/** The answer a mark is for, and whether it was put away rather than only seen. */
export interface SaidMark {
  id: string;
  gone?: true;
}

type Marked = Partial<Pick<DeskState, "agentSaidMarks">>;

/** Whether the person has seen `said`, the latest answer of the agent whose window is `view`. */
export const saidSeen = (s: Marked, view: string, said: Pick<AgentSaid, "id">) =>
  s.agentSaidMarks?.[view]?.id === said.id;

/** Whether the person put `said` away. */
export const saidGone = (s: Marked, view: string, said: Pick<AgentSaid, "id">) =>
  saidSeen(s, view, said) && s.agentSaidMarks?.[view]?.gone === true;

/** Mark `said` seen, or put away with `gone`; a mark already there for it stays unless it grows. */
export function markSaid(
  ctx: Pick<ShellCtx, "store">,
  view: string,
  said: Pick<AgentSaid, "id">,
  gone = false,
): void {
  const s = ctx.store.get();
  if (saidSeen(s, view, said) && (!gone || saidGone(s, view, said))) return;
  ctx.store.set((now) => ({
    agentSaidMarks: { ...now.agentSaidMarks, [view]: { id: said.id, ...(gone ? { gone } : {}) } },
  }));
}

/**
 * Whether the agent whose window is `view` has an answer the person has not seen yet; work going
 * on is not an answer (ADR 0797).
 */
export function saidUnread(s: DeskState, view: string): boolean {
  const said = agentSaid(s, view);
  return said !== undefined && said.state !== "working" && !saidSeen(s, view, said);
}

/** The views of every agent with an answer the person has not seen yet, for the agent bar. */
export function unreadViews(s: DeskState): string[] {
  const views = new Set([
    ...s.agentSends.map((x) => x.view),
    ...s.erisThreads.flatMap((t) => (t.view ? [t.view] : [])),
  ]);
  return [...views].filter((view) => saidUnread(s, view)).sort();
}
