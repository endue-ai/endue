/**
 * The apps used together with friends (ADR 0964), kept in the desk's store so that a restart goes
 * on with them: which app, with whom, and for each friend the last state sent and the last one
 * taken, which is what the next change of either is put together with. What the app keeps now is in
 * its own store. Each friend of each app has a slot of the store of its own, as a state may fill
 * one value; a state is written once the one before it is, and only the newest of those between.
 * An app a friend sent waits in its slot while this person is asked about it, where it fits: one
 * that does not is asked about until the desk ends.
 */
import type { BridgeClient, FriendAppOpen } from "@endue-ai/bridge";
import { sizeOf, VALUE_MOST } from "../../store-value";
import type { Change, Data, Kept } from "./side";

export const SHARES_KEY = "eris.friends.apps";
/** What a friend must hear is tried this long while their computer is off. */
export const TRIED_MS = 7 * 86_400_000;
/** Friends an app is used with, over all apps. */
export const SLOTS = 12;

/** A friend an app is used with. */
export interface Pair {
  id: string;
  name: string;
  /** Where in the store its states are. */
  slot: number;
  /** Their person opened it; until then their answer is waited for, to message `task`. */
  open: boolean;
  task?: string;
}

export interface Share {
  /** The number both Erises know it by. */
  id: string;
  /** The app here: this person's own, or the copy of the friend's. */
  app: string;
  name: string;
  /** It is this person's; else the friend in `with` made it. */
  mine: boolean;
  /** The keys of its store that are kept together. */
  keys: string[];
  with: Pair[];
}

/** The states a restart builds on. */
export type States = Pick<Kept, "sent" | "taken">;

/** Both ends have `data`, as the first state of each. */
export function evenOn(data: Data): States {
  const first = { n: 0, on: 0, data };
  return { sent: [first], taken: [first] };
}

/** What a run of the desk left of one share. */
export interface Left {
  share: Share;
  /** By friend. */
  states: Map<string, States>;
  /** The app a friend sent, which this person was being asked about. */
  offer?: FriendAppOpen;
}

const SLOT = Array.from({ length: SLOTS }, (_, slot) => slot);
const PARTS = ["base", "sent", "taken", "offer"] as const;
const keyOf = (slot: number, part: (typeof PARTS)[number]) => `eris.friends.app-${slot}.${part}`;

const text = (value: unknown): value is string => typeof value === "string" && value !== "";
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function readPair(value: unknown): Pair[] {
  const pair = value as Pair;
  const good = isRecord(value) && text(value.id) && text(value.name) && SLOT.includes(pair.slot);
  return good ? [{ ...pair, open: value.open === true }] : [];
}

/** `value` as a kept share; what an older desk or a broken file left is dropped. */
function read(value: unknown): Share[] {
  if (!isRecord(value) || !text(value.id) || !text(value.app) || !text(value.name)) return [];
  const { id, app, name, keys } = value;
  const pairs = Array.isArray(value.with) ? value.with.flatMap(readPair) : [];
  if (pairs.length === 0) return [];
  const known = Array.isArray(keys) ? keys.filter(text) : [];
  return [{ id, app, name, mine: value.mine === true, keys: known, with: pairs }];
}

function readChange(value: unknown): Change | undefined {
  if (!isRecord(value)) return undefined;
  const { n, on, data } = value;
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(on) || !isRecord(data)) return undefined;
  return { n: n as number, on: on as number, data };
}

export class Shares {
  readonly #core: Pick<BridgeClient, "call">;
  #kept: Share[] = [];
  /** What is still to be written, by key. */
  readonly #due = new Map<string, unknown>();
  /** Slots with something in them, maybe of another run. */
  readonly #used = new Set<number>();
  #writing: Promise<void> | undefined;

  constructor(core: Pick<BridgeClient, "call">) {
    this.#core = core;
  }

  /** Read what the last run left. */
  async load(): Promise<Left[]> {
    const value = await this.#read(SHARES_KEY);
    const found = Array.isArray(value) ? value.flatMap(read) : [];
    const here = new Set(this.#kept.map(({ id }) => id));
    const before = found.filter(({ id }) => !here.has(id));
    this.#kept = [...before, ...this.#kept];
    for (const { with: pairs } of before) for (const { slot } of pairs) this.#used.add(slot);
    return Promise.all(
      before.map(async (share) => {
        const states = new Map<string, States>();
        for (const { id, slot } of share.with) {
          const [base, sent, taken] = await Promise.all(
            (["base", "sent", "taken"] as const).map(async (part) =>
              readChange(await this.#read(keyOf(slot, part))),
            ),
          );
          const none = evenOn({});
          states.set(id, {
            sent: sent ? [...(base ? [base] : []), sent] : none.sent,
            taken: taken ? [taken] : none.taken,
          });
        }
        const [pair] = share.with;
        if (share.mine || !pair || pair.open) return { share, states };
        const offer = await this.#read(keyOf(pair.slot, "offer"));
        return isRecord(offer) && offer.kind === "app.open"
          ? { share, states, offer: offer as unknown as FriendAppOpen }
          : { share, states };
      }),
    );
  }

  list(): readonly Share[] {
    return this.#kept;
  }

  /** A slot nobody has; undefined when all are taken. */
  slot(): number | undefined {
    const taken = new Set(this.#kept.flatMap((share) => share.with.map((pair) => pair.slot)));
    return SLOT.find((slot) => !taken.has(slot));
  }

  /** Keep `share`, in place of what was kept of it. One with nobody left goes. */
  put(share: Share): void {
    const others = this.#kept.filter(({ id }) => id !== share.id);
    this.#kept = share.with.length > 0 ? [...others, share] : others;
    this.#write(SHARES_KEY, this.#kept);
    const before = new Set(SLOT);
    for (const { with: pairs } of this.#kept) for (const { slot } of pairs) before.delete(slot);
    // A slot nobody has keeps no state of an app that is not used together any more.
    for (const slot of before)
      if (this.#used.delete(slot)) for (const part of PARTS) this.#write(keyOf(slot, part), null);
  }

  drop(id: string): void {
    const share = this.#kept.find((one) => one.id === id);
    if (share) this.put({ ...share, with: [] });
  }

  /** Keep where `slot` stands: two states sent at most, and the last one taken (`lasting`). */
  states(slot: number, { sent, taken }: States): void {
    this.#used.add(slot);
    this.#write(keyOf(slot, "base"), sent.length > 1 ? sent[0] : null);
    this.#write(keyOf(slot, "sent"), sent.at(-1));
    this.#write(keyOf(slot, "taken"), taken.at(-1));
  }

  /** Keep the app a friend sent while the person is asked about it; nothing once they answered. */
  offer(slot: number, offer?: FriendAppOpen): void {
    this.#used.add(slot);
    this.#write(keyOf(slot, "offer"), offer && sizeOf(offer) <= VALUE_MOST ? offer : null);
  }

  /** Resolves once every change is written. */
  async settled(): Promise<void> {
    while (this.#writing) await this.#writing;
  }

  async #read(key: string): Promise<unknown> {
    const answer = await this.#core.call("store.get", { key }).catch(() => undefined);
    return answer?.value;
  }

  #write(key: string, value: unknown): void {
    this.#due.set(key, value);
    this.#writing ??= this.#flush().finally(() => {
      this.#writing = undefined;
    });
  }

  async #flush(): Promise<void> {
    // What is changed in the same turn is one write.
    await Promise.resolve();
    for (const [key, value] of this.#due) {
      this.#due.delete(key);
      await this.#core.call("store.set", { key, value }).catch(() => {});
    }
  }
}
