/**
 * Eris's promises (ADR 0650), kept on this computer: the timers that run, the reminders that wait
 * for a time or an event, and what she told a short while ago (so "10분 미뤄" can bring it back).
 * `toJSON` is what the shell storage keeps (`eris-promises`); a new book reads it back, so a
 * restart loses nothing, and what came due while the desk was closed is due at once.
 */
import {
  MAX_AHEAD_MS,
  MAX_PLEDGES,
  MAX_TIMER_MS,
  MAX_TIMERS,
  PLEDGE_EVENTS,
  type Pledge,
  type PledgeInput,
  TOLD_MS,
} from "./types";

/** Why a promise was not taken. */
export class PledgeError extends Error {
  constructor(readonly why: "full" | "timers" | "when" | "past") {
    super(`promise refused: ${why}`);
    this.name = "PledgeError";
  }
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const isPledge = (value: unknown): value is Pledge => {
  const v = record(value);
  const timed = typeof v.at === "number";
  const evented = typeof v.on === "string" && PLEDGE_EVENTS.includes(v.on as never);
  return (
    typeof v.id === "string" &&
    (v.kind === "timer" || v.kind === "reminder") &&
    typeof v.about === "string" &&
    typeof v.made === "number" &&
    (v.state === "waiting" || v.state === "told") &&
    (timed || evented)
  );
};

/** What the shell storage keeps. */
export interface BookState {
  pledges: Pledge[];
  /** The next id's number. */
  next: number;
}

/** A stored book, or an empty one when what was kept is not one. */
export function bookState(value: unknown): BookState {
  const v = record(value);
  const pledges = Array.isArray(v.pledges) ? v.pledges.filter(isPledge) : [];
  return { pledges, next: typeof v.next === "number" ? v.next : pledges.length + 1 };
}

/** Timed ones by their time, then those that wait for an event, oldest first. */
const byTime = (a: Pledge, b: Pledge): number =>
  (a.at ?? Number.POSITIVE_INFINITY) - (b.at ?? Number.POSITIVE_INFINITY) || a.made - b.made;

/** Told before its time, and not at it yet when she told it. */
const runsOn = (p: Pledge): boolean => p.before !== undefined && (p.at ?? 0) > (p.told ?? 0);

/** The last thing that happened to it: told, or made. */
const touched = (p: Pledge): number => Math.max(p.made, p.told ?? 0);
/** The order it was made in, from its id (`p12`). */
const order = (p: Pledge): number => Number(p.id.slice(1)) || 0;

export class Book {
  #state: BookState;
  readonly #listeners = new Set<() => void>();
  /** What was cancelled while this book was open, so a line held for it is not said. */
  readonly #cancelled = new Set<string>();

  constructor(kept?: unknown) {
    this.#state = bookState(kept);
  }

  /** Keep a new promise; refuses one past the limits, without a time or event, or in the past. */
  add(input: PledgeInput, now: number): Pledge {
    const waiting = this.#state.pledges.filter((p) => p.state === "waiting");
    if (waiting.length >= MAX_PLEDGES) throw new PledgeError("full");
    if (input.kind === "timer" && waiting.filter((p) => p.kind === "timer").length >= MAX_TIMERS)
      throw new PledgeError("timers");
    if (input.at === undefined && !input.on) throw new PledgeError("when");
    if (input.at !== undefined && (input.at < now - 1000 || input.at > now + MAX_AHEAD_MS))
      throw new PledgeError("past");
    if (input.kind === "timer" && (input.length ?? 0) > MAX_TIMER_MS) throw new PledgeError("past");
    const id = `p${this.#state.next++}`;
    const pledge: Pledge = { ...input, id, made: input.made ?? now, state: "waiting" };
    this.#state.pledges = [...this.#state.pledges, pledge].sort(byTime);
    this.#changed();
    return pledge;
  }

  get(id: string): Pledge | undefined {
    return this.#state.pledges.find((p) => p.id === id);
  }

  /** Every promise still waiting, the soonest first; those that wait for an event last. */
  waiting(): Pledge[] {
    return this.#state.pledges.filter((p) => p.state === "waiting");
  }

  /** The timers that run, the soonest to end first; one told of `before` its end runs on to it. */
  timers(): Pledge[] {
    return this.#state.pledges.filter(
      (p) => p.kind === "timer" && p.at !== undefined && (p.state === "waiting" || runsOn(p)),
    );
  }

  /** The waiting promises whose time to be told has come. */
  due(now: number): Pledge[] {
    return this.waiting().filter((p) => p.at !== undefined && p.at - (p.before ?? 0) <= now);
  }

  /** The promise the person most likely means by "that": the last one made or told. */
  latest(now: number, kind?: Pledge["kind"]): Pledge | undefined {
    const live = this.#state.pledges.filter(
      (p) => (p.state === "waiting" || now - (p.told ?? 0) < TOLD_MS) && (!kind || p.kind === kind),
    );
    return live.sort((a, b) => touched(b) - touched(a) || order(b) - order(a))[0];
  }

  /** Its event happened: due now. */
  fire(id: string, now: number): void {
    this.#edit(id, (p) => (p.state === "waiting" ? { ...p, at: now } : p));
  }

  /** Keep what an event watcher learnt (the runs going on when it was made). */
  note(id: string, change: Partial<Pick<Pledge, "runs">>): void {
    this.#edit(id, (p) => ({ ...p, ...change }));
  }

  /** She said it. */
  told(id: string, now: number): void {
    this.#edit(id, (p) => ({ ...p, state: "told", told: now }));
  }

  /** Take it out; answers what was taken. */
  cancel(id: string): Pledge | undefined {
    const pledge = this.get(id);
    if (!pledge) return undefined;
    this.#state.pledges = this.#state.pledges.filter((p) => p.id !== id);
    this.#cancelled.add(id);
    this.#changed();
    return pledge;
  }

  /** Whether `id` was cancelled while this book was open. */
  cancelled(id: string): boolean {
    return this.#cancelled.has(id);
  }

  /**
   * Put it off by `ms`: a told one is due again `ms` from now, a waiting one `ms` after its time.
   * One that waits for an event has no time to put off: undefined.
   */
  postpone(id: string, ms: number, now: number): Pledge | undefined {
    const pledge = this.get(id);
    if (!pledge) return undefined;
    if (pledge.state === "waiting" && pledge.at === undefined) return undefined;
    const at = pledge.state === "told" ? now + ms : (pledge.at ?? now) + ms;
    const { told: _told, before, ...rest } = pledge;
    const moved: Pledge = { ...rest, at, state: "waiting" };
    // Told already, it is told again at its new time; one that still waits keeps its head start.
    if (before !== undefined && pledge.state === "waiting") moved.before = before;
    if (pledge.kind === "timer") moved.length = (pledge.length ?? 0) + ms;
    this.#edit(id, () => moved);
    return moved;
  }

  /** Forget what was told longer ago than `TOLD_MS`, and one that ran on once its time is over. */
  prune(now: number): void {
    const kept = this.#state.pledges.filter((p) => {
      if (p.state === "waiting") return true;
      return runsOn(p) ? now < (p.at ?? 0) : now - (p.told ?? 0) < TOLD_MS;
    });
    if (kept.length === this.#state.pledges.length) return;
    this.#state.pledges = kept;
    this.#changed();
  }

  toJSON(): BookState {
    return structuredClone(this.#state);
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #edit(id: string, change: (p: Pledge) => Pledge): void {
    let changed = false;
    this.#state.pledges = this.#state.pledges
      .map((p) => {
        if (p.id !== id) return p;
        const next = change(p);
        changed ||= next !== p;
        return next;
      })
      .sort(byTime);
    if (changed) this.#changed();
  }

  #changed(): void {
    for (const listener of [...this.#listeners]) listener();
  }
}
