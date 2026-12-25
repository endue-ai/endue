/** A turn a stopped desk cut short (ADR 0507): the core ends it with a cut line and never runs it
 * again; at the next start Eris says once what it had done and what it had not, on her card when
 * the desk is back (ADR 0812, `back.ts`), on this notice where the card cannot show. Which turn she
 * told is kept in the runtime's storage, so she does not say it twice. */
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";

export const CUT_TOLD = "eris.cut-told";

export async function tellCutTurn(
  ctx: Pick<ShellCtx, "bridge" | "store" | "runtime">,
): Promise<void> {
  const kept = ctx.bridge?.brain?.kept;
  if (!kept) return;
  const cut = await kept.cutTurn().catch(() => null);
  if (!cut) return;
  const told = await ctx.bridge.storage.get<string>(CUT_TOLD).catch(() => undefined);
  if (told === cut.turnId) return;
  await ctx.bridge.storage.set(CUT_TOLD, cut.turnId).catch(() => undefined);
  const lang = ctx.store.get().lang;
  const done = cut.done.length
    ? erisText(lang, "cut.done", { steps: cut.done.join(", ") })
    : erisText(lang, "cut.nothing");
  ctx.runtime.notify({
    caller: "desk",
    title: erisText(lang, "cut.title"),
    body: `${erisText(lang, "cut.asked", { asked: cut.asked })} ${done}`,
    level: "warning",
  });
}
