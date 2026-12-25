/**
 * The way to one friend an app is used with (ADR 0964): the state of its data goes over as one
 * message at a time, the first at once and the next ones paced, as the messages of a week are
 * counted; while the friend's Eris does not answer it is tried again more and more seldom, and at
 * once when that Eris is heard of. What is in a state, and what a state of theirs changes, is
 * `side.ts`.
 */
import type { FriendMessage } from "@endue-ai/bridge";
import type { ShellCtx } from "../../shell/context";
import { sizeOf } from "../../store-value";
import type { Link } from "../link";
import { same } from "./merge";
import type { Pair, States } from "./shares";
import { type Change, type Data, lasting, Side } from "./side";

/** What an app keeps may take this much to go over: it is also kept in one value of the store. */
export const SHARE_MOST = 60 * 1024;
const HOUR = 3_600_000;
/** How long after a message the next one goes, by how many went in the last hour. */
const GAPS = [
  { upTo: 20, ms: 1000 },
  { upTo: 100, ms: 5000 },
] as const;
const LONGEST_GAP = 30_000;
/** How long after a message that did not arrive the next one goes. */
const AGAIN = [30_000, 120_000, 600_000] as const;
const LONGEST_AGAIN = HOUR;

export const gapOf = (sent: number): number =>
  GAPS.find(({ upTo }) => sent <= upTo)?.ms ?? LONGEST_GAP;
export const againOf = (tries: number): number => AGAIN[tries - 1] ?? LONGEST_AGAIN;

export interface EndDeps {
  ctx: Pick<ShellCtx, "ticker" | "wall">;
  link: Pick<Link, "ask">;
  /** Keep where it stands. */
  keep(states: States): void;
  /** The friend's desk does not use it any more. */
  left(): void;
  /** It cannot go over: it is too much, or the week's messages are used up. Told once each. */
  stuck(why: "tooMuch" | "limit"): void;
}

export class End {
  readonly pair: Pair;
  readonly #deps: EndDeps;
  readonly #share: string;
  readonly #side: Side;
  /** Whose change is on its way, where it is another friend's. */
  #by: string | undefined;
  #sent: number[] = [];
  #tries = 0;
  #notBefore = 0;
  #off: (() => void) | undefined;
  readonly #told = new Set<string>();

  /**
   * `now` is what the app keeps here; `states` are the last each end is known to have, `before` the
   * desk started again or just now.
   */
  constructor(
    deps: EndDeps,
    about: { share: string; pair: Pair; owner: boolean; before: boolean },
    now: Data,
    states: States,
  ) {
    this.#deps = deps;
    this.#share = about.share;
    this.pair = about.pair;
    const { sent, taken } = states;
    // The desk may have ended before the last number was kept: a number used twice is not heard.
    const last = sent.at(-1)?.n ?? 0;
    const n = about.before ? Math.max(last, deps.ctx.wall()) : last;
    this.#side = new Side(
      {
        owner: about.owner,
        send: (change) => this.#send(change),
        changed: () => deps.keep(lasting(this.#side.kept())),
      },
      {
        now,
        n,
        sent,
        taken,
        had: sent.at(-1) ?? { n: 0, on: 0, data: {} },
        even: true,
        fresh: false,
      },
    );
    // What was changed here since: the friend opened it later than it was sent.
    if (about.before || !same(now, sent.at(-1)?.data)) this.#side.stale();
  }

  /** The app here holds `now`; `by` is the friend who changed it, where it was one. */
  set(now: Data, by?: string): void {
    this.#by = by;
    this.#side.set(now);
  }

  /** Their state: what the app here holds with it. */
  take(change: Change): Data {
    this.#heard();
    return this.#side.take(change);
  }

  /** Say what there is here, as they may have missed it, and that this desk is there. */
  again(): void {
    this.#heard();
    this.#side.stale();
  }

  stop(): void {
    this.#off?.();
    this.#side.stop();
  }

  /** Their Eris is there: nothing waits any longer. */
  #heard(): void {
    this.#tries = 0;
    this.#notBefore = 0;
    this.#off?.();
    this.#off = undefined;
  }

  async #send(change: Change): Promise<boolean> {
    const { ctx, link, left } = this.#deps;
    if (ctx.wall() < this.#notBefore) return false;
    if (sizeOf(change.data) > SHARE_MOST) {
      this.#stuck("tooMuch");
      return false;
    }
    this.#told.delete("tooMuch");
    const by = this.#by;
    const message = { kind: "app.change", share: this.#share, ...change, ...(by ? { by } : {}) };
    const at = ctx.wall();
    this.#sent = [...this.#sent.filter((one) => at - one < HOUR), at];
    const came = await link
      .ask(this.pair.id, message as FriendMessage)
      .then((asked) => asked.came)
      .catch(() => ({ problem: "offline" as const }));
    if ("message" in came && came.message.kind === "ok") {
      this.#told.clear();
      this.#heard();
      const rest = at + gapOf(this.#sent.length) - ctx.wall();
      if (rest > 0) await new Promise<void>((done) => void ctx.ticker.after(rest, done));
      return true;
    }
    if ("message" in came && came.message.kind === "app.stop") {
      left();
      return true;
    }
    const limit = "problem" in came && came.problem === "limit";
    if (limit) this.#stuck("limit");
    this.#tries = limit ? AGAIN.length + 1 : this.#tries + 1;
    const wait = againOf(this.#tries);
    this.#notBefore = ctx.wall() + wait;
    this.#off?.();
    this.#off = ctx.ticker.after(wait, () => void this.#side.push());
    return false;
  }

  #stuck(why: "tooMuch" | "limit"): void {
    if (this.#told.has(why)) return;
    this.#told.add(why);
    this.#deps.stuck(why);
  }
}
