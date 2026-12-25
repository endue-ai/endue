/**
 * The appointments two people are being asked about (ADR 0963), kept in the desk's store so that a
 * restart goes on with them: which friend, when and where, what each said so far, and the message
 * that waits for an answer. One goes once it is made or not, or once its time is over. A friend's
 * Eris may say a thing twice; the appointment's id finds it again.
 */
import type { BridgeClient, FriendMeetWhat } from "@endue-ai/bridge";
import type { Span } from "./windows";

export const MEETS_KEY = "eris.friends.meets";
/** Kept at once; an older one is let go for a newer. */
const MOST = 20;

export interface Meet {
  id: string;
  /** Asked by this Eris, or by the friend's. */
  mine: boolean;
  friend: { id: string; name: string };
  what: FriendMeetWhat;
  time: Span;
  place?: string;
  /** The message whose answer is waited for (`mine`), or that waits for this person's. */
  task?: string;
  /** What this person said, and what the friend did. */
  me?: boolean;
  them?: boolean;
}

const text = (value: unknown): value is string => typeof value === "string" && value !== "";

/** `value` as a kept appointment; what an older desk or a broken file left is dropped. */
function read(value: unknown): Meet | undefined {
  const meet = value as Meet | null;
  const { id, friend, what, time } = meet ?? ({} as Partial<Meet>);
  if (!text(id) || !text(friend?.id) || !text(friend?.name) || !text(what)) return undefined;
  if (!Number.isFinite(time?.start) || !Number.isFinite(time?.end)) return undefined;
  return meet ?? undefined;
}

export class Meets {
  readonly #core: Pick<BridgeClient, "call">;
  #kept: Meet[] = [];
  #writing: Promise<void> = Promise.resolve();

  constructor(core: Pick<BridgeClient, "call">) {
    this.#core = core;
  }

  /** Read what the last run left, without those whose time is over at `now`. */
  async load(now: number): Promise<Meet[]> {
    const answer = await this.#core.call("store.get", { key: MEETS_KEY }).catch(() => undefined);
    const found = Array.isArray(answer?.value) ? answer.value : [];
    const here = new Set(this.#kept.map((m) => m.id));
    const before = found
      .map(read)
      .filter((m): m is Meet => m !== undefined && m.time.start > now && !here.has(m.id));
    this.#kept = [...before, ...this.#kept].slice(-MOST);
    if (before.length !== found.length) this.#write();
    return before;
  }

  /** The appointment `id` with `friend`: nobody reaches another friend's by its number. */
  get(id: string, friend?: string): Meet | undefined {
    return this.#kept.find((m) => m.id === id && (friend === undefined || m.friend.id === friend));
  }

  put(meet: Meet): Meet {
    this.#kept = [...this.#kept.filter((m) => m.id !== meet.id), meet].slice(-MOST);
    this.#write();
    return meet;
  }

  /** Change the appointment `id`; undefined once it is gone. */
  change(id: string, more: Partial<Meet>): Meet | undefined {
    const meet = this.get(id);
    return meet && this.put({ ...meet, ...more });
  }

  drop(id: string): void {
    if (!this.get(id)) return;
    this.#kept = this.#kept.filter((m) => m.id !== id);
    this.#write();
  }

  /** Let go of all of them; answers which there were. */
  clear(): Meet[] {
    const all = this.#kept;
    if (all.length === 0) return all;
    this.#kept = [];
    this.#write();
    return all;
  }

  /** Resolves once every change is written. */
  settled(): Promise<void> {
    return this.#writing;
  }

  #write(): void {
    const value = this.#kept;
    const write = () => this.#core.call("store.set", { key: MEETS_KEY, value });
    this.#writing = this.#writing.then(write).then(
      () => undefined,
      () => undefined,
    );
  }
}
