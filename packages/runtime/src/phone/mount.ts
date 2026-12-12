/**
 * The runtime's side of the phone page (ADR 0646): her questions to the open pages and their lines
 * read as answers (`asks.ts`), and her lines while the person is away (`tell.ts`, which the gate
 * finds under the desk's attention state). Mounted once by the shell; a desk without the phone page
 * answers its calls with unsupported, and nothing else changes.
 */
import type { BridgeClient } from "@endue-ai/bridge";
import { asksFor } from "../eris/asks";
import type { ShellCtx } from "../shell/context";
import { mountPhoneAsks } from "./asks";
import { mountPhoneTell } from "./tell";

export function mountPhone(
  ctx: Pick<ShellCtx, "store" | "wall" | "attention">,
  core: Pick<BridgeClient, "call" | "onEvent">,
): () => void {
  const offTell = ctx.attention ? mountPhoneTell(core, ctx.attention) : () => {};
  const offAsks = mountPhoneAsks(asksFor(ctx.store), core, {
    lang: () => ctx.store.get().lang,
    now: () => ctx.wall(),
  });
  return () => {
    offTell();
    offAsks();
  };
}
