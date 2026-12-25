/**
 * Eris's check on the desk (JV-26, ADR 0671): `desk.eris.check`, the read-only tool the brain gives
 * the parts of the person's request to before she says a task is done. It answers how many parts
 * are missing and what to say; her turn's card shows the parts and counts the check (`turn.ts`).
 * The core leaves the tool out of a turn while the person has the check off.
 */
import type { ShellCtx } from "../shell/context";
import { answerOf, CHECK_COMMAND, CHECK_TOOL, partsOf } from "./check";
import { erisText } from "./copy";

export function mountCheck(ctx: Pick<ShellCtx, "store" | "runtime">): () => void {
  const off = ctx.runtime.commands?.define(CHECK_COMMAND, {
    title: () => erisText(ctx.store.get().lang, "check.tool"),
    keywords: ["check", "verify", "done", "eris", "확인", "에리스"],
    owner: "desk",
    run: (args) => answerOf(partsOf(args)),
    agent: CHECK_TOOL,
  });
  return () => off?.();
}
