/** What a window of an island is called (ADR 0800): what its title bar names. */
import { windowsOf } from "../shell/actions";
import { surfaceTitle, type Titled } from "../shell/titles";
import { shownTab } from "../surface/tree";
import { resolveView } from "../surface/views";

export function windowName(ctx: Titled, id: string): string {
  const s = ctx.store.get();
  const p = windowsOf(s).find((w) => w.id === id);
  return surfaceTitle(ctx, p ? resolveView(s, p, shownTab(p).view) : id);
}
