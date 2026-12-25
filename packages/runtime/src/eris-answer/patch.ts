/**
 * A change to an answer on screen (ADR 0890): parts set, taken out or added, by the place they
 * show in (from 0), with no new answer. What the person did in a part that stays moves with it
 * (a box ticked, a slider's value); what they did in a part that was set or taken out goes with
 * that part. Pure.
 */
import type { Did } from "./answers";
import { type Block, readBlock } from "./blocks";
import { isObject, listOf, MOST } from "./read";
import { checkVars } from "./vars-read";

export interface Change {
  set: Array<{ index: number; block: Block }>;
  remove: number[];
  append: Block[];
}

const SHAPE = "{ set?: [{ index, block }], remove?: [index], append?: [block] }";

const indexAt = (value: unknown, at: string): number => {
  if (!Number.isInteger(value) || Number(value) < 0)
    throw new Error(`${at} is a part's place in the answer, from 0.`);
  return Number(value);
};

/** The change `args` describe, each part read as a card's is; an Error says what to change. */
export function readChange(args: unknown): Change {
  if (!isObject(args)) throw new Error(`A change is ${SHAPE}.`);
  const list = <T>(value: unknown, at: string, read: (item: unknown, at: string) => T) =>
    value === undefined ? [] : listOf(value, at, 1, MOST.blocks, read);
  const set = list(args.set, "set", (item, at) => {
    if (!isObject(item)) throw new Error(`${at} is { index, block }.`);
    return {
      index: indexAt(item.index, `${at}.index`),
      block: readBlock(item.block, `${at}.block`),
    };
  });
  const remove = list(args.remove, "remove", indexAt);
  const append = list(args.append, "append", readBlock);
  if (set.length + remove.length + append.length === 0)
    throw new Error(`The change holds nothing: give it ${SHAPE}.`);
  return { set, remove, append };
}

/** `blocks` and what the person did in them, after `change`; an Error where it does not fit. */
export function patched(
  blocks: readonly Block[],
  did: Did,
  change: Change,
): { blocks: Block[]; did: Did } {
  const last = blocks.length - 1;
  const within = (index: number, what: string) => {
    if (index > last)
      throw new Error(`${what} names part ${index}; the answer's parts are 0 to ${last}.`);
  };
  const next: Array<Block | null> = [...blocks];
  const anew = new Set<number>();
  for (const { index, block } of change.set) {
    within(index, "set");
    next[index] = block;
    anew.add(index);
  }
  for (const index of change.remove) {
    within(index, "remove");
    next[index] = null;
  }
  const out: Block[] = [];
  /** Where a part that stays as it was stands now. */
  const moved = new Map<number, number>();
  next.forEach((block, index) => {
    if (block === null) return;
    if (!anew.has(index)) moved.set(index, out.length);
    out.push(block);
  });
  out.push(...change.append);
  if (out.length === 0) throw new Error("The change would leave the answer no part.");
  if (out.length > MOST.blocks)
    throw new Error(`An answer holds at most ${MOST.blocks} parts; this would make ${out.length}.`);
  checkVars(out, "parts");
  const kept: Did = {};
  for (const [key, value] of Object.entries(did)) {
    const [head, ...rest] = key.split(".");
    const to = moved.get(Number(head));
    if (to !== undefined) kept[[to, ...rest].join(".")] = value;
  }
  return { blocks: out, did: kept };
}
