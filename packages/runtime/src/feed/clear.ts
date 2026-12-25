/**
 * When the desk is clear for what comes by itself at its start (ADR 0625, ADR 0813): no overlay has
 * covered it for a while. The first run, its welcome back, the palette and a question of the
 * Permissions app are overlays, and what opens or asks by itself waits for their end.
 */

/**
 * How long the desk must have shown with no overlay: the first run and its welcome back come up a
 * moment after the start, and nothing comes under them or over them.
 */
export const SETTLE_MS = 6_000;

/** How often a start looks whether the desk is clear. */
const LOOK_MS = 2_000;

/** Whether an overlay shows over the desk now. */
const covered = (doc: Document | undefined): boolean =>
  doc?.querySelector(".desk-surface--overlay:not([hidden])") != null;

/** Answers, asked again and again with the time, whether no overlay has shown for `settle`. */
export function clearing(
  doc: Document | undefined,
  settle: number = SETTLE_MS,
): (now: number) => boolean {
  /** Since when no overlay has covered the desk, as far as the looks saw. */
  let since: number | undefined;
  return (now) => {
    if (covered(doc)) since = undefined;
    else since ??= now;
    return since !== undefined && now - since >= settle;
  };
}

/** What a part that comes by itself at the start waits for, and how it looks. */
export interface AtStart {
  /** The end of the desk's start (`ShellCtx.started`), when the person's settings are read. */
  started: Promise<void> | undefined;
  /** Where the overlays show. */
  doc: Document | undefined;
  settle: number | undefined;
  now(): number;
  every(ms: number, look: () => void): () => void;
}

/** Runs `run` once, when the desk's start is over and the desk is clear; answers what stops it. */
export function onceClear(at: AtStart, run: () => void): () => void {
  const clear = clearing(at.doc, at.settle);
  let over = false;
  let stop = () => {};
  const look = () => {
    if (over || !clear(at.now())) return;
    over = true;
    stop();
    run();
  };
  const begin = () => {
    if (over) return;
    stop = at.every(LOOK_MS, look);
    // `every` may have looked already, before there was anything to stop.
    if (over) stop();
    else look();
  };
  if (at.started) void at.started.then(begin);
  else begin();
  return () => {
    over = true;
    stop();
  };
}
