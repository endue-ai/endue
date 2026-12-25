/**
 * Agents' held calls asked in words (ADR 0621): each `perm.approval` of an agent (Eris's own
 * too) becomes her question, and the person's answer goes back with `perm.approve`, as the
 * Permissions app's buttons did. What waits at start comes from `perm.pending`; a call another
 * answerer settled, or whose caller went, leaves with `perm.settled`. The answers are the card's
 * (ADR 0623, ADR 0941), but words never give a lasting grant: yes, its number, and "only for this
 * conversation" answer `task` where the call has a task and `once` where it has none, since any voice
 * in the room, a video's too, can say them; no denies. Only a press of the card's Allow lasts.
 * Her own call denied by a no that says more hands the person's line on to her as her next line.
 * Her own send in a turn the person started carries a pause: it may count down instead of asking
 * for its number (ADR 0786), and a countdown nobody stopped allows that one call, never longer.
 * A call of a request from away is asked where the person wrote it (`far`, ADR 0960), and waits
 * for their word however long it takes: nobody at the desk could stop a countdown.
 * Any call of her own turn is asked at once, also one that offers no task answer (ADR 0923).
 */
import type { BridgeClient, PermApprovalData } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { workQuestion } from "../work/ask";
import { buildAsked } from "./ask-build";
import { approvalLine, approvalTier, pauseLine, sends } from "./ask-words";
import { workAsked, workSaid } from "./ask-work";
import type { Asks } from "./asks";
import { farFor } from "./far";
import { handsOff } from "./hands-off";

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
    const answer = (answer: "always" | "once" | "task" | "deny") => () =>
      core.call("perm.approve", { approvalId: data.approvalId, answer, scope: MANAGE });
    const lang = ctx.store.get().lang;
    // Her own send in a turn the person started counts down, unless they want every call asked.
    const settings = ctx.runtime.settings;
    const far = farFor(ctx.store).holds(data, ctx.store.get());
    const seconds = Math.min(10, Math.max(0, Number(settings.get<number>(SEND_PAUSE, 5)) || 0));
    const pausing =
      mine &&
      !far &&
      data.task !== undefined &&
      seconds > 0 &&
      settings.get<string>(APPROVALS, "important") !== "every" &&
      sends(data, title);
    // A build says which agent and what it costs, with the whole prompt below it (ADR 0952).
    const built = buildAsked(lang, data, ctx.store.get().localAgents);
    const shown = said ?? built?.said;
    const line = approvalLine(lang, data, mine ? null : nameOf(ctx, data.caller), title, shown);
    const whole =
      workQuestion(lang, data)?.whole ?? (built?.prompt ? { line, text: built.prompt } : undefined);
    asks.add({
      id: `approval:${data.approvalId}`,
      kind: "approval",
      line,
      ...(whole ? { whole } : {}),
      tier: approvalTier(data, title),
      ...(mine ? {} : { from: nameOf(ctx, data.caller) }),
      ...(far ? { far: { data, sends: sends(data, title) } } : {}),
      // Her call in a turn the person started: they wait on it now. A call asked at every time
      // offers no task answer, yet names the turn it holds (`turn`): asked only once she rests,
      // it would wait on itself while she thinks.
      ...(mine && (data.turn ?? data.task) ? { urgent: true } : {}),
      // Said, an answer never outlasts the conversation (ADR 0941): once without a task.
      yes: answer(data.task ? "task" : "once"),
      no: answer("deny"),
      // "Don't take my mouse" to an act on the computer is a no (ADR 1015).
      ...(data.action.startsWith("computer.")
        ? { reads: (said: string) => (handsOff(said) ? ("no" as const) : undefined) }
        : {}),
      conversation: answer(data.task ? "task" : "once"),
      ...(mine ? { change: answer("deny") } : {}),
      ...(pausing
        ? {
            pause: {
              seconds,
              line: pauseLine(lang, data, seconds, title, shown),
              go: answer("once"),
            },
          }
        : {}),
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
