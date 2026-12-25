/**
 * Who wants to know this person's Eris (ADR 0963): the person is asked on her island, once each,
 * and only a few at a time, as anybody may ask by a handle. The rest wait in Settings. A friend
 * who is known from now on is told of in one line.
 */
import type { FriendsStatus, FriendWaiting } from "@endue-ai/bridge";
import type { Asks } from "../eris/asks";
import type { ShellCtx } from "../shell/context";
import { friendsText } from "./copy";
import type { Core, Link } from "./link";
import { knownLine } from "./words";

/** Requests asked about at once. */
const MOST = 3;

const idOf = (waiting: FriendWaiting) => `held:friend-request-${waiting.handle}`;

export interface KnowingDeps {
  store: ShellCtx["store"];
  asks: Pick<Asks, "add" | "drop" | "has">;
  link: Pick<Link, "status" | "answer">;
  tell(line: string, problem: boolean): void;
  /** A friend is known from now on: their Eris may ask when the person is free. */
  met(): void;
  /** The person's Eris has no handle: they never gave her one, or erased their friends. */
  nobody(): void;
  /** How it stands now, each time that changed. */
  status(now: FriendsStatus): void;
}

/** Follow who waits and who is known now; returns what stops it. */
export function mountKnowing(deps: KnowingDeps, core: Pick<Core, "onEvent">): () => void {
  const { store, asks, link, tell, met, nobody, status: heard } = deps;
  const t = (key: Parameters<typeof friendsText>[1], params?: Record<string, string>) =>
    friendsText(store.get().lang, key, params);
  /** Those asked about, by their question. */
  const asked = new Map<string, FriendWaiting>();

  const answer = async (waiting: FriendWaiting, accept: boolean) => {
    asked.delete(idOf(waiting));
    await link.answer(waiting.id, accept);
  };
  const ask = (waiting: FriendWaiting) => {
    const { handle } = waiting;
    const line = t("request", { name: waiting.name ?? handle, handle });
    asked.set(idOf(waiting), waiting);
    asks.add({
      id: idOf(waiting),
      kind: "held",
      tier: 2,
      line,
      replies: { yes: "", no: t("request.kept") },
      island: { state: t("request.state"), line, yes: t("request.yes"), no: t("request.no") },
      yes: () => answer(waiting, true),
      no: () => answer(waiting, false),
    });
  };
  const show = (status: FriendsStatus) => {
    const waiting = status.state === "off" ? [] : status.waiting;
    const here = new Set(waiting.map(idOf));
    for (const id of [...asked.keys()]) {
      if (here.has(id)) continue;
      // Answered in Settings, or forgotten.
      asked.delete(id);
      asks.drop(id);
    }
    for (const one of waiting) if (asked.size < MOST && !asked.has(idOf(one))) ask(one);
  };
  const look = async (known?: string) => {
    const status = await link.status().catch(() => undefined);
    if (!status) return;
    if (!status.me) nobody();
    heard(status);
    show(status);
    const friend = known && status.friends.find((f) => f.id === known);
    if (!friend) return;
    tell(knownLine(store.get().lang, friend.name), false);
    met();
  };
  const off = core.onEvent((event) => {
    if (event.event === "friends.changed") void look(event.data.known);
  });
  // The first look also lets the desk begin to read what comes.
  void look();
  return () => {
    off();
    for (const id of asked.keys()) asks.drop(id);
  };
}
