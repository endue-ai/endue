/**
 * Routines' held calls asked in words (ADR 0621): a call a routine held for the person (ADR 0500)
 * becomes her question, and the answer goes back with `routines.answer`. The core holds the call
 * while the person is away; she asks once they are back (`ask-mount.ts`). One that lapses, or is
 * answered elsewhere, stops waiting with `routines.changed` and leaves the queue.
 */
import type { BridgeClient, RoutineHeld } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { critical } from "./ask-words";
import type { Asks } from "./asks";
import { erisText } from "./copy";

type Ctx = Pick<ShellCtx, "store">;

export function watchHeld(
  ctx: Ctx,
  core: Pick<BridgeClient, "onEvent" | "call">,
  asks: Asks,
): () => void {
  const names = new Map<string, string>();
  const heard = (call: RoutineHeld) => {
    const id = `held:${call.heldId}`;
    if (call.state !== "waiting") return asks.drop(id);
    const answer = (answer: "approve" | "deny") => () =>
      core.call("routines.answer", { heldId: call.heldId, answer });
    const name = names.get(call.routineId) ?? call.routineId;
    asks.add({
      id,
      kind: "held",
      line: erisText(ctx.store.get().lang, "ask.held", { name, title: call.title }),
      from: name,
      tier: critical(call.command) || critical(call.title) ? 3 : 2,
      yes: answer("approve"),
      no: answer("deny"),
    });
  };
  const off = core.onEvent((event) => {
    if (event.event !== "routines.changed") return;
    if (event.data.run) names.set(event.data.run.routineId, event.data.run.name);
    if (event.data.held) heard(event.data.held);
  });
  void core.call("routines.list", {}).then(
    ({ routines, held }) => {
      for (const { routine } of routines) names.set(routine.id, routine.name);
      for (const call of held) heard(call);
    },
    () => {},
  );
  return off;
}
