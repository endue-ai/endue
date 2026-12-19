/**
 * Where a line about watching stops (ADR 0833): "watch this", and while she watches "done" or
 * "never mind", are taken before a protocol's phrase (`takeProtocol`), so typed and spoken lines
 * both reach them. The skills module (`skills.ts`) registers how; a desk without it takes nothing.
 */
import type { Store } from "../shell/state";

type Taker = (line: string) => Promise<string> | undefined;

const takers = new WeakMap<Store, Taker>();

/** Register how the desk with `store` takes watching lines; the returned function withdraws it. */
export function useSkillLines(store: Store, take: Taker): () => void {
  takers.set(store, take);
  return () => {
    if (takers.get(store) === take) takers.delete(store);
  };
}

/** Her reply to a line about watching, or undefined at once when it is none. */
export const takeSkill = (ctx: { store: Store }, line: string): Promise<string> | undefined =>
  takers.get(ctx.store)?.(line);
