/**
 * An order the person pays for on their iPhone, followed to its end (ADR 0954): the mirror window's
 * words are looked at until they say it was placed, then how long it takes to arrive is read off the
 * phone. It only looks: the press was the person's. It ends with the order, with the window, when the
 * person stops her, or after a while.
 */
import { arrivesIn, type Line, ordered, textsOf } from "./words";

/** How often she looks, how long she waits for the press, and for the time once it was pressed. */
export const EVERY_MS = 1000;
export const MOST_MS = 10 * 60_000;
export const TIME_MS = 15_000;
/** How many looks may find no window before it counts as closed: it moves, and it is redrawn. */
const GONE = 8;

export interface FollowDeps {
  /** The lines the phone shows now; undefined while no window shows it. */
  read(): Promise<Line[] | undefined>;
  now(): number;
  /** Call `run` in `ms`; answers what calls it off. */
  later(ms: number, run: () => void): () => void;
  /** It was ordered; `arrives` is when it comes (ms since the epoch), when the phone says it. */
  placed(arrives: number | undefined): void;
  /** She looks no more, whatever came of it. */
  ended?(): void;
}

/** Follow the order on the phone; answers what stops it. */
export function follow({ read, now, later, placed, ended }: FollowDeps): () => void {
  const start = now();
  let going = true;
  let off = () => {};
  let missed = 0;
  let before: Set<string> | undefined;
  /** When it arrives, as the screens before the press said it. */
  let said: number | undefined;
  let paid: number | undefined;

  const end = () => {
    going = false;
    off();
  };
  /** Take in what the phone shows; whether to look again. */
  const look = (lines: Line[] | undefined): boolean => {
    const at = now();
    missed = lines ? 0 : missed + 1;
    if (paid === undefined) {
      if (missed > GONE || at - start > MOST_MS) return false;
      if (!lines) return true;
      if (before && ordered(lines, before)) paid = at;
      before ??= textsOf(lines);
    }
    const wait = lines && arrivesIn(lines, at);
    if (paid === undefined) {
      if (wait !== undefined) said = wait;
      return true;
    }
    // Without a word of it so far, the screens after the press may say it a moment later.
    const known = wait ?? said;
    if (known === undefined && missed <= GONE && at - paid < TIME_MS) return true;
    placed(known === undefined ? undefined : at + known);
    return false;
  };
  const next = async () => {
    const lines = await read().catch(() => undefined);
    if (!going) return;
    if (look(lines)) off = later(EVERY_MS, () => void next());
    else {
      end();
      ended?.();
    }
  };
  void next();
  return end;
}
