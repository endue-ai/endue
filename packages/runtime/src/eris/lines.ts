/**
 * A line for Eris run as her turn from outside the talk line (ADR 0622): a protocol's step goes
 * the way a typed line does once it is past the answer hooks, through `brain.say`, whose short-line
 * path runs a spoken command with no brain (ADR 0472). The talk line registers how; a desk without
 * one runs nothing and says so.
 */
import type { Store } from "../shell/state";
import type { FarHow, FarReply } from "./far";

export type RunLine = (text: string) => Promise<unknown>;
/** A line from away: her words come back, for where it was written. */
export type RunFar = (text: string, how: FarHow) => Promise<FarReply>;

export interface Lines {
  /** Past the answer hooks, as her turn. */
  run: RunLine;
  /** As the person's own words to her, typed elsewhere than on the talk line. */
  typed: RunLine;
  /** As their own words from away, in their messenger (ADR 0960). */
  far?: RunFar;
}

const runners = new WeakMap<Store, Lines>();
const NONE = "No talk line runs her lines here.";

/**
 * The talk line registers how a line becomes her turn, and how one the person typed to her
 * elsewhere (her island over other apps) or wrote from away goes; the returned function withdraws
 * them.
 */
export function useLines(
  store: Store,
  run: RunLine,
  typed: RunLine = run,
  far?: RunFar,
): () => void {
  const lines: Lines = { run, typed, ...(far ? { far } : {}) };
  runners.set(store, lines);
  return () => {
    if (runners.get(store) === lines) runners.delete(store);
  };
}

/** Run `text` as her turn; resolves when the turn ends, rejects when no talk line runs lines. */
export function runLine(store: Store, text: string): Promise<unknown> {
  return runners.get(store)?.run(text) ?? Promise.reject(new Error(NONE));
}

/**
 * A line the person typed to her outside the desk: whole, as the talk line takes one for her, the
 * answer to her waiting question first. Resolves once what it started ended.
 */
export function typeLine(store: Store, text: string): Promise<unknown> {
  return runners.get(store)?.typed(text) ?? Promise.reject(new Error(NONE));
}

/**
 * A line the person wrote from away (ADR 0960): it never answers what she asks at the desk, and
 * draws nothing there for them. Resolves to her words; rejects when the brain did not answer.
 */
export function farLine(store: Store, text: string, how: FarHow = {}): Promise<FarReply> {
  return runners.get(store)?.far?.(text, how) ?? Promise.reject(new Error(NONE));
}
