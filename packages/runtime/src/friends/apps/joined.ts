/**
 * One app used together with friends, on this desk (ADR 0964): what its windows show and save
 * (`held.ts`), the way to each friend it is used with (`end.ts`), and the line over its page that
 * says who uses it. An owner's app may be used with several; each friend's end knows only the
 * owner's, who hands what one changed on to the others with their name.
 */
import type { AppStores } from "../../apps-stores";
import type { ShellCtx } from "../../shell/context";
import type { Link } from "../link";
import { End } from "./end";
import { Held } from "./held";
import type { Pair, Share, Shares, States } from "./shares";
import type { Change, Data } from "./side";

export interface JoinedDeps {
  ctx: Pick<ShellCtx, "ticker" | "wall">;
  link: Pick<Link, "ask">;
  stores: AppStores;
  shares: Pick<Shares, "put" | "states">;
  /** The line over the page, for the names of who uses it, the owner first. */
  line(names: string[]): string;
  /** What this person's friends call them. */
  me(): string;
  /** The friend's desk does not use it any more. */
  left(share: Share, pair: Pair): void;
  stuck(share: Share, pair: Pair, why: "tooMuch" | "limit"): void;
}

export class Joined {
  readonly #deps: JoinedDeps;
  readonly #held: Held;
  readonly #ends = new Map<string, End>();
  /** Where each friend who was asked and did not open it yet will start from. */
  readonly #from = new Map<string, States>();
  readonly #offTap: () => void;
  #share: Share;
  #over = false;

  /** `now` is what the app keeps, by key. */
  constructor(deps: JoinedDeps, share: Share, now: Data) {
    const { stores } = deps;
    const { app } = share;
    this.#deps = deps;
    this.#share = share;
    this.#held = new Held(
      {
        post: (window, message) => stores.post(window, message),
        write: (key, value) => void stores.write(app, key, value).catch(() => {}),
        changed: (data) => this.#set(data),
      },
      now,
      stores.used(app).pages,
    );
    this.#offTap = stores.tap(app, this.#held);
  }

  get share(): Share {
    return this.#share;
  }

  get now(): Data {
    return this.#held.now;
  }

  pair(id: string): Pair | undefined {
    return this.#share.with.find((pair) => pair.id === id);
  }

  /** Keep what is known of `pair`, a friend it is used with or is offered to. */
  put(pair: Pair): void {
    const { with: pairs } = this.#share;
    const known = pairs.some(({ id }) => id === pair.id);
    this.#keep({
      with: known ? pairs.map((p) => (p.id === pair.id ? pair : p)) : [...pairs, pair],
    });
  }

  /** `pair` is asked to use it, from `states` on. */
  offer(pair: Pair, states: States): void {
    this.#from.set(pair.id, states);
    this.#deps.shares.states(pair.slot, states);
    this.put(pair);
  }

  /** The friend `id`, who was asked, uses it from now on, or did `before` the desk started again. */
  open(id: string, before = false): void {
    const [pair, states] = [this.pair(id), this.#from.get(id)];
    if (!pair || !states) return;
    this.#from.delete(id);
    const { ctx, link, shares, left, stuck } = this.#deps;
    const { task: _, ...rest } = pair;
    const opened = { ...rest, open: true };
    this.put(opened);
    const end = new End(
      {
        ctx,
        link,
        keep: (kept) => shares.states(pair.slot, kept),
        left: () => left(this.#share, opened),
        stuck: (why) => stuck(this.#share, opened, why),
      },
      { share: this.#share.id, pair: opened, owner: this.#share.mine, before },
      this.now,
      states,
    );
    this.#ends.set(pair.id, end);
    this.together();
  }

  /** What the friend `id` has now, with whose change where it is not theirs; false when they do
   * not use it. */
  take(id: string, change: Change, by?: string): boolean {
    const end = this.#ends.get(id);
    if (!end) return false;
    const now = end.take(change);
    const who = by ?? end.pair.name;
    this.#held.put(now, who);
    for (const other of this.#ends.values()) if (other !== end) other.set(now, who);
    this.#keys();
    return true;
  }

  /** The friend `id` does not use it any more; true while somebody still does or is asked. */
  drop(id: string): boolean {
    this.#ends.get(id)?.stop();
    this.#ends.delete(id);
    this.#from.delete(id);
    this.#keep({ with: this.#share.with.filter((pair) => pair.id !== id) });
    if (this.#share.with.length > 0) this.together();
    return this.#share.with.length > 0;
  }

  /** The friend `id` is there again: they hear what there is. */
  again(id: string): void {
    this.#ends.get(id)?.again();
  }

  /** It is used by nobody but this person from here on, or the desk ends (`kept`). */
  stop(kept = false): void {
    if (this.#over) return;
    this.#over = true;
    this.#offTap();
    for (const end of this.#ends.values()) end.stop();
    this.#ends.clear();
    if (!kept) this.#say("");
  }

  /** Say over the page who uses it. */
  together(): void {
    const others = [...this.#ends.values()].map(({ pair }) => pair.name);
    const me = this.#deps.me();
    const names = this.#share.mine ? [me, ...others] : [...others, me];
    this.#say(others.length > 0 ? this.#deps.line(names.filter(Boolean)) : "");
  }

  #say(line: string): void {
    this.#deps.stores.share(this.#share.app, { type: "desk:together", line }, line === "");
  }

  #set(now: Data): void {
    for (const end of this.#ends.values()) end.set(now);
    this.#keys();
  }

  /** The keys of its store are kept, for the next start: a store does not say which it has. */
  #keys(): void {
    const keys = Object.keys(this.now);
    if (keys.some((key) => !this.#share.keys.includes(key))) this.#keep({ keys });
  }

  #keep(more: Partial<Share>): void {
    this.#share = { ...this.#share, ...more };
    this.#deps.shares.put(this.#share);
  }
}
