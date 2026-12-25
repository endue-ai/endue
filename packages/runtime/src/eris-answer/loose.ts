/**
 * A card's composed parts read one by one (ADR 0890): the ones that read are the answer, and the
 * ones that do not are left out and named, so a part a brain got wrong costs that part and not a
 * turn. Pure.
 */
import { type Block, readBlock } from "./blocks";
import { listOf, MOST } from "./read";
import { checkVars, PartError } from "./vars-read";

/** A part left out of an answer: where it stood among the parts given (`blocks[3]`), and why. */
export interface Dropped {
  at: string;
  why: string;
}

/**
 * The parts of `value` that read, and those left out with why (ADR 0890): one part a brain got
 * wrong does not cost the answer its others. A part whose formula or name does not hold with the
 * rest goes too, and the rest is looked at again. It throws only when no part reads, or when
 * `value` is not a list of 1 to 12.
 */
export function readBlocksLoose(
  value: unknown,
  at = "blocks",
): { blocks: Block[]; dropped: Dropped[] } {
  const items = listOf(value, at, 1, MOST.blocks, (item) => item);
  const kept: Array<{ block: Block; from: number }> = [];
  const gone: Array<Dropped & { from: number }> = [];
  items.forEach((item, from) => {
    try {
      kept.push({ block: readBlock(item, `${at}[${from}]`), from });
    } catch (error) {
      gone.push({ from, at: `${at}[${from}]`, why: (error as Error).message });
    }
  });
  for (;;) {
    try {
      checkVars(
        kept.map((each) => each.block),
        at,
        (index) => kept[index]?.from ?? index,
      );
      break;
    } catch (error) {
      if (!(error instanceof PartError)) throw error;
      const [left] = kept.splice(error.part, 1);
      if (!left) throw error;
      gone.push({ from: left.from, at: `${at}[${left.from}]`, why: error.message });
    }
  }
  gone.sort((a, b) => a.from - b.from);
  const dropped = gone.map(({ at: where, why }) => ({ at: where, why }));
  if (kept.length === 0)
    throw new Error(`No part of ${at} reads: ${dropped.map((each) => each.why).join(" ")}`);
  return { blocks: kept.map((each) => each.block), dropped };
}

/**
 * The parts of `blocks` whose names hold together: one whose formula or name does not is left
 * out, and the rest is looked at again. For parts that came one by one (her words, `auto.ts`),
 * where there is nobody to tell.
 */
export function heldTogether(blocks: readonly Block[]): Block[] {
  const kept = [...blocks];
  for (;;) {
    try {
      checkVars(kept);
      return kept;
    } catch (error) {
      if (!(error instanceof PartError) || kept.splice(error.part, 1).length === 0) throw error;
    }
  }
}
