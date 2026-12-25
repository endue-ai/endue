/**
 * One end of an app two people use together (ADR 0964): this computer's state of the app's data, and
 * what goes to and comes from the other end so that both have the same. Each end numbers the states
 * it sends and says with each the last of the other's that is in it, so the end that gets one knows
 * what both had before and puts together what each changed since (`merge.ts`). One state at a time is
 * on its way: what is changed meanwhile goes in the next, so a burst costs one message. What the
 * other end sends again is taken once. Pure but for `send`, and it goes to and from JSON whole.
 */
import { merge, same } from "./merge";

/** What an app keeps, by key. */
export type Data = Record<string, unknown>;

/** A state on its way: its number, and the last number of the other end that is in it. */
export interface Change {
  n: number;
  on: number;
  data: Data;
}

export interface Kept {
  now: Data;
  n: number;
  /** The last states sent, and the last ones taken, the oldest first: what the next builds on. */
  sent: Change[];
  taken: Change[];
  /** The last state sent that the other end is known to have. */
  had: Change;
  /** The other end has `now`, or will say what it made of it. */
  even: boolean;
  /** The person here changed something since the last state sent. */
  fresh: boolean;
}

/** States kept to build on: as many as can cross on their way, one after the other. */
const KEPT_MOST = 12;

/** The state numbered `n` of `all`, or where it is no longer kept, one before it: what was added
 * since then stays for sure. Never a later one, whose items would seem taken away. */
const at = (all: Change[], n: number) => all.findLast((s) => s.n <= n);

/** What a restart needs of `kept`: the state the other end's last word was built on, as one on its
 * way may be built on it too, the last it is known to have, and its last word. */
export function lasting({ sent, taken, had }: Kept): Pick<Kept, "sent" | "taken"> {
  const last = taken.slice(-1);
  const base = at(sent, last[0]?.on ?? 0);
  return { sent: base && base.n < had.n ? [base, had] : [had], taken: last };
}

export interface SideOptions {
  /** The owner's changes stand where both changed the same. */
  owner: boolean;
  /** Send it; true once the other end took it. */
  send(change: Change): Promise<boolean>;
  /** Something to keep over a restart changed. */
  changed?(): void;
}

export class Side {
  readonly #options: SideOptions;
  #kept: Kept;
  #going = false;
  #over = false;

  constructor(options: SideOptions, kept: Kept) {
    this.#options = options;
    this.#kept = kept;
  }

  /** The end that starts with `data`, which the other end has too, as number 0 of each. */
  static start(options: SideOptions, data: Data): Side {
    const first = { n: 0, on: 0, data };
    return new Side(options, {
      now: data,
      n: 0,
      sent: [first],
      taken: [first],
      had: first,
      even: true,
      fresh: false,
    });
  }

  get now(): Data {
    return this.#kept.now;
  }

  kept(): Kept {
    return this.#kept;
  }

  /** The app here holds `now` from here on. */
  set(now: Data): void {
    if (same(now, this.#kept.now)) return;
    this.#kept = { ...this.#kept, now, even: false, fresh: true };
    this.#options.changed?.();
    void this.push();
  }

  /** The other end may have missed what there is here: it goes again. */
  stale(): void {
    this.#kept = { ...this.#kept, even: false, fresh: true };
    void this.push();
  }

  /** The other end's state: what the app here holds with it. */
  take(change: Change): Data {
    const { taken, now } = this.#kept;
    const last = taken.at(-1)?.n ?? 0;
    if (change.n <= last) return now;
    // The owner's word is the last one, so the two never go on answering each other: a friend's end
    // that changed nothing since what it sent waits for it, and takes it as it is.
    const { owner } = this.#options;
    const quiet = !owner && !this.#kept.fresh;
    const base = () => this.#both(Number.POSITIVE_INFINITY, last, change.n, change.on);
    const latest = change.on === this.#kept.n;
    const merged = quiet && latest ? change.data : this.#merge(base(), now, change.data);
    this.#kept = {
      ...this.#kept,
      now: merged,
      taken: [...taken, change].slice(-KEPT_MOST),
      had: this.#kept.sent.find((s) => s.n === change.on) ?? this.#kept.had,
      even: quiet || ((latest || !owner) && same(merged, change.data)),
    };
    this.#options.changed?.();
    void this.push();
    return merged;
  }

  /** Send what the other end does not have, one state after the other. */
  async push(): Promise<void> {
    if (this.#going || this.#over) return;
    this.#going = true;
    try {
      while (!this.#over && !this.#kept.even) {
        const { sent, taken, n, now } = this.#kept;
        const change = { n: n + 1, on: taken.at(-1)?.n ?? 0, data: now };
        this.#kept = {
          ...this.#kept,
          n: change.n,
          sent: this.#needed([...sent, change]),
          even: true,
          fresh: false,
        };
        this.#options.changed?.();
        const took = await this.#options.send(change).catch(() => false);
        if (took) {
          this.#kept = { ...this.#kept, had: change };
          this.#options.changed?.();
          continue;
        }
        // It may have come after all: the next one says the same and more under a new number.
        this.#kept = { ...this.#kept, even: false, fresh: true };
        this.#options.changed?.();
        return;
      }
    } finally {
      this.#going = false;
    }
  }

  stop(): void {
    this.#over = true;
  }

  /** `sent` without what no word of the other end builds on any more, and not too many. */
  #needed(sent: Change[]): Change[] {
    const { taken, had } = this.#kept;
    const base = at(sent, taken.at(-1)?.on ?? 0);
    const kept = base ? sent.slice(sent.indexOf(base)) : sent;
    if (kept.length <= KEPT_MOST) return kept;
    const spare = kept.findIndex((s, i) => i > 0 && s.n !== had.n);
    return kept.filter((_, i) => i !== spare);
  }

  #merge(base: Data, mine: Data, theirs: Data): Data {
    return (this.#options.owner ? merge(base, mine, theirs) : merge(base, theirs, mine)) as Data;
  }

  /**
   * What is both in this end's state `m`, which has the other's `has` in it, and in the other's
   * `t`, which has this end's `on` in it. Where the two crossed on their way it is no state of
   * either: it is what each end made of the two before.
   */
  #both(m: number, has: number, t: number, on: number): Data {
    const { sent, taken } = this.#kept;
    const [mine, theirs] = [at(sent, on), at(taken, has)];
    if (has >= t || !mine) return theirs?.data ?? {};
    if (on >= m || !theirs) return mine?.data ?? {};
    if (mine.on >= theirs.n) return mine.data;
    if (theirs.on >= mine.n) return theirs.data;
    // More crossed than is kept: what is nearest has to do.
    if (mine.n >= m || theirs.n >= t) return mine.data;
    return this.#merge(this.#both(mine.n, mine.on, theirs.n, theirs.on), mine.data, theirs.data);
  }
}
