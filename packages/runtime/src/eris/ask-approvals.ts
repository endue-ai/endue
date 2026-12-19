/**
 * Agents' held calls asked in words (ADR 0621): each `perm.approval` of an agent (Eris's own
 * too) becomes her question, and the person's answer goes back with `perm.approve`, as the
 * Permissions app's buttons did. What waits at start comes from `perm.pending`; a call another
 * answerer settled, or whose caller went, leaves with `perm.settled`. The answers are the card's
 * (ADR 0623): yes allows once, "for this conversation" answers `task` where the call has a task, no
 * denies; nothing spoken gives a lasting grant. Her own call denied by a no that says more hands
 * the person's line on to her as her next line. Her own send in a turn the person started carries
 * a pause: it may count down instead of asking for its number (ADR 0786).
 */
import type { BridgeClient, PermApprovalData } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { approvalLine, approvalTier, pauseLine, sends } from "./ask-words";
import { workAsked, workSaid } from "./ask-work";
import type { Asks } from "./asks";

const MANAGE = { permission: "perm:manage" } as const;
const ERIS = "agent:eris";
/** Seconds her own send counts down before it goes; 0 asks for the number (ADR 0786). */
export const SEND_PAUSE = "desk.eris.send-pause";
const APPROVALS = "desk.eris.approvals";

type Ctx = Pick<ShellCtx, "store" | "runtime"> & {
  bridge?: Pick<ShellCtx["bridge"], "localAgents">;
};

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
  /** Held calls whose question waits for the session it names to be read (ask-work.ts). */
  const reading = new Set<string>();
  const add = (data: PermApprovalData) => {
    if (!data.caller.startsWith("agent:")) return;
    if (!workAsked(data)) return put(data);
    reading.add(data.approvalId);
    const lang = ctx.store.get().lang;
    void workSaid(ctx.bridge?.localAgents, lang, data).then((said) => {
      // Answered elsewhere while the session was read: nothing to ask.
      if (reading.delete(data.approvalId)) put(data, said);
    });
  };
  const put = (data: PermApprovalData, said?: { what: string; target: string }) => {
    const mine = data.caller === ERIS;
    const title =
      data.action === "cmd.invoke"
        ? ctx.runtime.commands.list().find((c) => c.id === data.target)?.title
        : undefined;
    const answer = (answer: "once" | "task" | "deny") => () =>
      core.call("perm.approve", { approvalId: data.approvalId, answer, scope: MANAGE });
    const lang = ctx.store.get().lang;
    // Her own send in a turn the person started counts down, unless they want every call asked.
    const settings = ctx.runtime.settings;
    const seconds = Math.min(10, Math.max(0, Number(settings.get<number>(SEND_PAUSE, 5)) || 0));
    const pausing =
      mine &&
      data.task !== undefined &&
      seconds > 0 &&
      settings.get<string>(APPROVALS, "important") !== "every" &&
      sends(data, title);
    asks.add({
      id: `approval:${data.approvalId}`,
      kind: "approval",
      line: approvalLine(lang, data, mine ? null : nameOf(ctx, data.caller), title, said),
      tier: approvalTier(data, title),
      ...(mine ? {} : { from: nameOf(ctx, data.caller) }),
      // Her call in a turn the person started: they wait on it now.
      ...(mine && data.task ? { urgent: true } : {}),
      yes: answer("once"),
      no: answer("deny"),
      ...(data.task ? { conversation: answer("task") } : {}),
      ...(mine ? { change: answer("deny") } : {}),
      ...(pausing ? { pause: { seconds, line: pauseLine(lang, data, seconds, title, said) } } : {}),
    });
  };
  const off = core.onEvent((event) => {
    if (event.event === "perm.approval") add(event.data);
    else if (event.event === "perm.settled" && event.data.kind === "approval") {
      reading.delete(event.data.id);
      asks.drop(`approval:${event.data.id}`);
    }
  });
  void core.call("perm.pending", { scope: MANAGE }).then(
    ({ approvals }) => {
      for (const data of approvals) add(data);
    },
    () => {},
  );
  return off;
}
