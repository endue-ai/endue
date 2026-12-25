/**
 * Where a thread of her work ends when its window lies out of sight in an island (ADR 0800): on
 * the island's card, which stands at the edge of the app for it, instead of the chip at the
 * screen's edge that names a window off the screen (`eris/thread-edge.ts`).
 */
import { type Box, boxOf } from "../eris/errand-targets";
import type { ShellCtx } from "../shell/context";

export interface IslandEnd {
  /** The island's id as an end: `island:` and its line. */
  id: string;
  box: Box;
}

/** The card of the island window `window` is in, in `host`'s coordinates, while it is drawn. */
export type IslandEndOf = (window: string) => IslandEnd | undefined;

export function islandEndIn(
  host: HTMLElement,
  ctx: Pick<ShellCtx, "store"> & Partial<Pick<ShellCtx, "pages">>,
): IslandEndOf {
  return (window) => {
    const line = ctx.store.get().islands.owned[window]?.line;
    if (line === undefined) return undefined;
    const card = [...host.ownerDocument.querySelectorAll<HTMLElement>(".island-card")].find(
      (el) => el.dataset.line === String(line),
    );
    if (!card?.getClientRects().length) return undefined;
    return { id: `island:${line}`, box: boxOf(card, host, ctx.pages) };
  };
}
