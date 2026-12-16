/**
 * Profiles raised for Eris's work with agents (JN-01, ADR 0766, ADR 0770): while an agent has work
 * she handed it running or waiting, or a thread of hers goes to it (she asks it, it answered, the
 * task goes on), its profile floats on the desk (ADR 0460) as a call-up floats it, so her thread
 * to it ends on its face and its answer shows beside it; it goes again once neither is left. A profile
 * the person floated, called up or dragged is theirs and stays. Under its name it says what the
 * agent does now, from its run's last step (JN-02). Pure: `agent-floats.ts` keeps it.
 */
import { rowGist } from "../eris/agent-steps";
import type { Helper } from "../eris/delegation";
import { toAgent } from "../eris/threads-mount";
import { ENDUE_AGENT_VIEW } from "../system/endue-ids";
import { LOCAL_VIEW } from "../system/local-ids";
import type { AgentFloat, DeskState } from "./state";

const BUSY = new Set<Helper["state"]>(["queued", "running", "needs_input"]);

/** The view of the agent a handed task went to. */
export const helperView = (h: Pick<Helper, "source" | "agent">) =>
  `${h.source === "local" ? LOCAL_VIEW : ENDUE_AGENT_VIEW}${h.agent}`;

/** The agents a thread of hers goes to now (`threads-mount.ts`), by view. */
const threadViews = (s: Partial<Pick<DeskState, "erisThreads">>): string[] =>
  (s.erisThreads ?? []).flatMap((t) =>
    t.view && toAgent(t) && t.phase !== "back" && t.phase !== "pulled" ? [t.view] : [],
  );

/** The floats `s` should have for its work with agents, or undefined when it has them already. */
export function raisedFloats(
  s: Pick<DeskState, "floats" | "helpers"> & Partial<Pick<DeskState, "erisThreads">>,
): AgentFloat[] | undefined {
  const busy = new Set([
    ...s.helpers.filter((h) => BUSY.has(h.state)).map(helperView),
    ...threadViews(s),
  ]);
  const kept = s.floats.filter((f) => !f.raised || busy.has(f.view));
  const raised = [...busy]
    .filter((view) => !kept.some((f) => f.view === view))
    .map((view): AgentFloat => ({ view, raised: true }));
  if (!raised.length && kept.length === s.floats.length) return undefined;
  return [...kept, ...raised];
}

/** `f` as the person's own: it no longer goes with the handed work. */
export function owned(f: AgentFloat): AgentFloat {
  const { raised: _, ...own } = f;
  return own;
}

/** What agent `view`'s handed work does now: its newest running task's last step, if it said one. */
export function floatGist(
  s: Pick<DeskState, "helpers" | "lang" | "localSteps">,
  view: string,
): string | undefined {
  const row = s.helpers.find((h) => h.state === "running" && helperView(h) === view);
  return row ? rowGist(s, row) : undefined;
}
