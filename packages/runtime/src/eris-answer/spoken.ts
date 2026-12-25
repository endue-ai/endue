/**
 * The rows and tables laid out from her own words (`auto.ts`), remembered by the part itself: in
 * them a line that starts with "=" is what she said ("=SUM(B1:B5)", in an answer about a sheet),
 * so no formula is read there (ADR 0889). A part she composed, in a card or in a fence among her
 * words, is not one of these. Her answers live in memory only, and so does this.
 */
import type { Block } from "./blocks";

const SPOKEN = new WeakSet<object>();

/** Remember `block` as laid out from her words, and give it back. */
export function spoken<T extends Block>(block: T): T {
  SPOKEN.add(block);
  return block;
}

/** Whether `block` was laid out from her words. */
export const isSpoken = (block: Block): boolean => SPOKEN.has(block);
