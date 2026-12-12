/**
 * A line for Eris run as her turn from outside the talk line (ADR 0622): a protocol's step goes
 * the way a typed line does once it is past the answer hooks, through `brain.say`, whose short-line
 * path runs a spoken command with no brain (ADR 0472). The talk line registers how; a desk without
 * one runs nothing and says so.
 */
import type { Store } from "../shell/state";

export type RunLine = (text: string) => Promise<unknown>;

const runners = new WeakMap<Store, RunLine>();

/** The talk line registers how a line becomes her turn; the returned function withdraws it. */
export function useLines(store: Store, run: RunLine): () => void {
  runners.set(store, run);
  return () => {
    if (runners.get(store) === run) runners.delete(store);
  };
}

/** Run `text` as her turn; resolves when the turn ends, rejects when no talk line runs lines. */
export function runLine(store: Store, text: string): Promise<unknown> {
  const run = runners.get(store);
  return run ? run(text) : Promise.reject(new Error("No talk line runs her lines here."));
}
