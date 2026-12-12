/**
 * Agents' held calls asked in words (ADR 0621): each `perm.approval` of an agent (Eris's own
 * too) becomes her question, and the person's answer goes back with `perm.approve`, as the
 * Permissions app's buttons did. What waits at start comes from `perm.pending`; a call another
 * answerer settled, or whose caller went, leaves with `perm.settled`. The answers are the card's
 * (ADR 0623): yes allows once, "for this conversation" answers `task` where the call has a task, no
 * denies; nothing spoken gives a lasting grant. Her own call denied by a no that says more hands
 * the person's line on to her as her next line.
 */
import type { BridgeClient, PermApprovalData } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { approvalLine, approvalTier } from "./ask-words";
import type { Asks } from "./asks";

const MANAGE = { permission: "perm:manage" } as const;
const ERIS = "agent:eris";

type Ctx = Pick<ShellCtx, "store" | "runtime">;

/** An agent by its caller id: a local agent's or a directory agent's name, else its id. */
function nameOf(ctx: Ctx, caller: string): string {
  const id = caller.slice("agent:".length);
  const s = ctx.store.get();
  return (
    s.localAgents.find((a) => a.id === id)?.name ??
    s.endue.agents.find((a) => a.id === id)?.name ??
    s.agents.find((a) => a.id === id)?.name ??
    id
  );
}

export function watchApprovals(
  ctx: Ctx,
  core: Pick<BridgeClient, "onEvent" | "call">,
  asks: Asks,
): () => void {
  const add = (data: PermApprovalData) => {
    if (!data.caller.startsWith("agent:")) return;
    const mine = data.caller === ERIS;
    const title =
      data.action === "cmd.invoke"
        ? ctx.runtime.commands.list().find((c) => c.id === data.target)?.title
        : undefined;
    const answer = (answer: "once" | "task" | "deny") => () =>
      core.call("perm.approve", { approvalId: data.approvalId, answer, scope: MANAGE });
    const lang = ctx.store.get().lang;
    asks.add({
      id: `approval:${data.approvalId}`,
      kind: "approval",
      line: approvalLine(lang, data, mine ? null : nameOf(ctx, data.caller), title),
      tier: approvalTier(data, title),
      // Her call in a turn the person started: they wait on it now.
      ...(mine && data.task ? { urgent: true } : {}),
      yes: answer("once"),
      no: answer("deny"),
      ...(data.task ? { conversation: answer("task") } : {}),
      ...(mine ? { change: answer("deny") } : {}),
    });
  };
  const off = core.onEvent((event) => {
    if (event.event === "perm.approval") add(event.data);
    else if (event.event === "perm.settled" && event.data.kind === "approval")
      asks.drop(`approval:${event.data.id}`);
  });
  void core.call("perm.pending", { scope: MANAGE }).then(
    ({ approvals }) => {
      for (const data of approvals) add(data);
    },
    () => {},
  );
  return off;
}
