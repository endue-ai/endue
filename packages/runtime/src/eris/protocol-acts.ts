/**
 * A protocol run's requests on her ledger (issue 1395; ADR 0655, ADR 0622). Each line step of a run is a
 * turn of hers and each routine step a routine run, so each makes a request of its own; this keeps
 * which of her newest requests (brain.acts) one run made, so "되돌려" takes them back as one
 * (brain.undo `requests`), "다시 해" does them again in the order they ran, and "방금 뭐 했어?" lists
 * them under the phrase. A run with a request of the person's between its steps is not kept, and a
 * kept run counts only while its requests are still her newest.
 */
import type { BrainActs, BrainActsResult } from "@endue-ai/bridge";
import type { Store } from "../shell/state";

/** The most requests her ledger keeps, and so lists (brain.acts `limit`). */
export const LISTED = 20;
/** How long a request's name may be, in characters, as the core keeps it. */
const NAME_MAX = 200;

type Seen = Pick<BrainActs, "request" | "at">;

export interface RunActs {
  phrase: string;
  /** Its requests, newest first, as brain.acts lists them. */
  requests: Seen[];
}

const runs = new WeakMap<Store, RunActs>();

const key = (r: Seen) => `${r.at}\n${r.request}`;
/** A line as the core names a request after it: words single-spaced, at most 200 characters. */
const named = (text: string) =>
  Array.from(text.split(/\s+/).filter(Boolean).join(" ")).slice(0, NAME_MAX).join("");

/**
 * The requests a run made: those new since `before`, newest first; undefined when it made none or
 * one of them is not one of its `steps` (a line's text, a routine's name), such as the person's own.
 */
export function runRequests(
  before: BrainActsResult,
  after: BrainActsResult,
  steps: readonly string[],
): Seen[] | undefined {
  const old = new Set(before.requests.map(key));
  const made = after.requests.filter((r) => !old.has(key(r)));
  const names = new Set(steps.map(named));
  // The core names a request as `named` does, so its name is compared as it stands.
  if (made.length === 0 || made.some((r) => !names.has(r.request))) return undefined;
  return made.map(({ request, at }) => ({ request, at }));
}

/** Keep `run` as the desk's last protocol run on her ledger. */
export function keepRun(store: Store, run: RunActs | undefined): void {
  if (run) runs.set(store, run);
  else runs.delete(store);
}

/** The desk's last protocol run on her ledger, if one was kept. */
export const keptRun = (store: Store): RunActs | undefined => runs.get(store);

/** Whether `run`'s requests are still her newest in `listed`, in the same order. */
export function onTop(run: RunActs, listed: BrainActsResult): boolean {
  const top = listed.requests.slice(0, run.requests.length);
  return (
    top.length === run.requests.length &&
    top.every((r, i) => key(r) === key(run.requests[i] as Seen))
  );
}

/** A brain.acts answer, or undefined for anything else (a desk without her ledger). */
export const ledgerOf = (value: unknown): BrainActsResult | undefined =>
  Array.isArray((value as BrainActsResult | undefined)?.requests)
    ? (value as BrainActsResult)
    : undefined;
