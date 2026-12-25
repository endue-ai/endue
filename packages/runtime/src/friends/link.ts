/**
 * The way to friends' Erises (ADR 0963) as the runtime uses it: a message sent with `ask` resolves
 * with its answer or with why there is none, across the events that bring them (friends.answered).
 * An answer may come before the call that sent the message returned its number; it is kept until
 * then. `follow` waits on a message sent before the desk started again.
 */
import type {
  BridgeClient,
  Friend,
  FriendMessage,
  FriendsAnsweredData,
  FriendsMessageData,
  FriendsStatus,
  FriendsUnanswered,
} from "@endue-ai/bridge";

export type Core = Pick<BridgeClient, "call" | "onEvent">;

/** What came of a message: what they answered, or why nothing did. */
export type Came = { message: FriendMessage } | { problem: FriendsUnanswered };

export interface Asked {
  /** The message's number, to follow it again. */
  task: string;
  came: Promise<Came>;
}

interface Waiter {
  resolve(came: Came): void;
  waiting?: (() => void) | undefined;
}

/** Answers kept for a number nobody waits for yet. */
const EARLY_MOST = 50;

export class Link {
  readonly #core: Core;
  readonly #waiters = new Map<string, Waiter>();
  readonly #early = new Map<string, FriendsAnsweredData[]>();
  readonly #off: () => void;

  constructor(core: Core, heard: (data: FriendsMessageData) => void) {
    this.#core = core;
    this.#off = core.onEvent((event) => {
      if (event.event === "friends.answered") this.#answered(event.data);
      else if (event.event === "friends.message") heard(event.data);
    });
  }

  async status(): Promise<FriendsStatus> {
    return (await this.#core.call("friends.status", {})).status;
  }

  /**
   * Send `message` to `to`. `waiting` hears that their person is being asked. With `until` the
   * desk tries on while their Eris is not running.
   */
  async ask(
    to: string,
    message: FriendMessage,
    how: { until?: string; waiting?: () => void } = {},
  ): Promise<Asked> {
    const { until, waiting } = how;
    const params = { to, message, ...(until ? { until } : {}) };
    const { task } = await this.#core.call("friends.send", params);
    return { task, came: this.follow(task, waiting) };
  }

  /** Wait on message `task`, sent before. */
  follow(task: string, waiting?: () => void): Promise<Came> {
    const came = new Promise<Came>((resolve) => {
      this.#waiters.set(task, { resolve, waiting });
    });
    const early = this.#early.get(task) ?? [];
    this.#early.delete(task);
    for (const data of early) this.#answered(data);
    return came;
  }

  /** Tell `to` something no answer matters of, tried until `until`. */
  async tell(to: string, message: FriendMessage, until: string): Promise<void> {
    await this.#core.call("friends.send", { to, message, until });
  }

  /** Answer the message `task`: with a message, that the person is asked, or that it is not taken. */
  async reply(task: string, answer: FriendMessage | "waiting" | "no"): Promise<boolean> {
    const more =
      answer === "waiting" ? { waiting: true } : answer === "no" ? {} : { message: answer };
    return this.#core.call("friends.reply", { task, ...more }).then(
      () => true,
      () => false,
    );
  }

  /** Accept or turn away somebody who asks to know this Eris. */
  async answer(id: string, accept: boolean): Promise<void> {
    await this.#core.call("friends.answer", { id, accept });
  }

  dispose(): void {
    this.#off();
    this.#waiters.clear();
  }

  #answered(data: FriendsAnsweredData): void {
    const waiter = this.#waiters.get(data.task);
    if (!waiter) {
      this.#early.set(data.task, [...(this.#early.get(data.task) ?? []), data]);
      for (const old of [...this.#early.keys()].slice(0, -EARLY_MOST)) this.#early.delete(old);
      return;
    }
    if (data.waiting) {
      waiter.waiting?.();
      return;
    }
    this.#waiters.delete(data.task);
    if (data.message) waiter.resolve({ message: data.message });
    else waiter.resolve({ problem: data.problem ?? "unknown" });
  }
}

/**
 * Somebody by name and handle. A friend who shares a name with another has the handle in it already
 * (desk-friends): a name is its owner's to choose.
 */
export const who = ({ name, handle }: { name?: string; handle: string }): string => {
  if (!name) return `@${handle}`;
  return name.endsWith(`(@${handle})`) ? name : `${name} (@${handle})`;
};

const bare = (name: string) =>
  name
    .toLocaleLowerCase()
    .replace(/(?:님|씨|さん|様|先生|女士)$/u, "")
    .replace(/[\s@.\-_()]+/gu, "");

/**
 * The friends `said` may mean: a handle or a whole name first, then a part of one ("민지" of
 * "김민지"), then the name under the ending Korean gives a friend's ("지민이"). Two that fit come
 * back both: the person says which.
 */
export function named(friends: readonly Friend[], said: string): Friend[] {
  const wanted = bare(said);
  if (!wanted) return [];
  const exact = friends.filter((f) => bare(f.handle) === wanted || bare(f.name) === wanted);
  if (exact.length > 0) return exact;
  if ([...wanted].length < 2) return [];
  const part = friends.filter((f) => bare(f.name).includes(wanted));
  return part.length > 0 || !/[가-힣]이$/u.test(wanted)
    ? part
    : named(friends, wanted.slice(0, -1));
}
