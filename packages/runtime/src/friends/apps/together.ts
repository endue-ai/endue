/**
 * Apps used together with friends (ADR 0964): which there are, across restarts, and what friends'
 * Erises say of them. An app Eris made goes over whole, page and data, once its person said yes
 * (`lend.ts`), and opens on the friend's desk once theirs did (`offers.ts`), as an app that reaches
 * nothing but its own data. From then on each end has the state of the other within a message
 * (`joined.ts`). Whoever says stop ends it: the owner's app stays, the friend's copy goes. Nobody
 * reaches an app by its number who is not a friend it is used with.
 */
import type {
  FriendAppChange,
  FriendMessage,
  FriendsMessageData,
  FriendsStatus,
} from "@endue-ai/bridge";
import type { AppStores } from "../../apps-stores";
import type { Asks } from "../../eris/asks";
import { ENDED_MS, farFor } from "../../eris/far";
import type { ShellCtx } from "../../shell/context";
import { iso, plainly } from "../asker";
import { type FriendsCopy, friendsText } from "../copy";
import type { Came, Core, Link } from "../link";
import { Joined } from "./joined";
import { Offers } from "./offers";
import { evenOn, type Pair, type Share, Shares, TRIED_MS } from "./shares";
import type { Data } from "./side";

const MANAGE = { permission: "app:manage" } as const;

export interface TogetherDeps {
  ctx: Pick<ShellCtx, "store" | "runtime" | "ticker" | "wall">;
  core: Core;
  asks: Pick<Asks, "add" | "drop">;
  link: Pick<Link, "status" | "ask" | "follow" | "tell" | "reply">;
  /** The person is at the computer: a friend who waits is asked about at once. */
  here(): boolean;
  tell(line: string, problem: boolean): void;
}

export class Together {
  readonly deps: TogetherDeps;
  readonly shares: Shares;
  readonly #joined = new Map<string, Joined>();
  readonly #offers: Offers;
  readonly #ready: Promise<void>;
  readonly #off: () => void;
  /** Apps saved for the first time since the desk started, and when. */
  readonly #new = new Map<string, number>();
  /** The revision of each app that friends have its page of. */
  readonly #sent = new Map<string, number>();
  #me = "";

  constructor(deps: TogetherDeps) {
    this.deps = deps;
    this.shares = new Shares(deps.core);
    this.#offers = new Offers(this);
    this.#off = deps.core.onEvent((event) => {
      if (event.event !== "app.changed") return;
      const { app, change, revision } = event.data;
      if (change === "installed") this.#new.set(app, deps.ctx.wall());
      if (change === "removed") void this.#removed(app);
      if (change === "updated") void this.#updated(app, revision);
    });
    this.#ready = this.#load().catch(() => {});
  }

  /** Resolves once it goes on with what the last run left. */
  ready(): Promise<void> {
    return this.#ready;
  }

  /** What apps save goes through here; undefined on a desk that cannot show it. */
  get stores(): AppStores | undefined {
    return this.deps.ctx.runtime.apps?.stores;
  }

  /** When `app` was made, where that was since the desk started. */
  made(app: string): number | undefined {
    return this.#new.get(app);
  }

  list(): Joined[] {
    return [...this.#joined.values()];
  }

  get(id: string): Joined | undefined {
    return this.#joined.get(id);
  }

  /** `share` is used together here from now on, with what the app keeps `now`. */
  join(share: Share, now: Data): Joined {
    const { ctx, link } = this.deps;
    const stores = this.stores;
    if (!stores) throw new Error("This desk shows no apps.");
    const joined = new Joined(
      {
        ctx,
        link,
        stores,
        shares: this.shares,
        line: (names) => this.t("app.together", { names: names.join(" · ") }),
        me: () => this.#me,
        left: ({ id }, pair) => void this.#ended(id, pair.id),
        stuck: ({ name: app }, { name }, why) => this.tell(`app.${why}`, { app, name }, true),
      },
      share,
      now,
    );
    this.#joined.set(share.id, joined);
    return joined;
  }

  /** What friends know of their friends now: who is none any more uses nothing together. */
  known(status: FriendsStatus): void {
    const me = status.me?.name ?? "";
    const other = me !== this.#me;
    this.#me = me;
    const friends = new Set(status.friends.map(({ id }) => id));
    void this.#ready.then(async () => {
      for (const joined of this.list()) {
        for (const { id } of joined.share.with)
          if (!friends.has(id)) await this.#gone(joined.share.id, id);
        if (other) joined.together();
      }
      this.#offers.known(friends);
    });
  }

  async heard({ task, from, message }: FriendsMessageData): Promise<void> {
    await this.#ready;
    const { link } = this.deps;
    const joined = "share" in message ? this.#joined.get(message.share) : undefined;
    const pair = joined?.pair(from.id);
    const ok: FriendMessage = { kind: "ok" };
    switch (message.kind) {
      case "app.open":
        if (!this.stores || (joined && !pair) || joined?.share.mine)
          return void link.reply(task, "no");
        if (!joined) return this.#offers.ask(task, from, message);
        // Its page is another now.
        await this.#offers.save(joined.share.app, joined.share.name, from.name, message);
        return void link.reply(task, { kind: "app.said", share: message.share, yes: true });
      case "app.said":
        void link.reply(task, ok);
        if (joined?.share.mine && pair && !pair.open) this.said(joined, pair, message.yes);
        return;
      case "app.change": {
        const taken = joined && pair && this.#take(joined, pair, message);
        return void link.reply(task, taken ? ok : { kind: "app.stop", share: message.share });
      }
      case "app.stop":
        void link.reply(task, ok);
        this.#offers.withdrawn(message.share, from.id);
        return this.#ended(message.share, from.id);
      default:
        return void link.reply(task, "no");
    }
  }

  /** The friend answered whether they open it. */
  said(joined: Joined, { id, name }: Pair, yes: boolean): void {
    const { name: app } = joined.share;
    if (yes) joined.open(id);
    else this.#drop(joined, id);
    this.tell(yes ? "app.opened" : "app.refused", { app, name });
  }

  /** What came of the app that was sent; `quiet` where the person hears it another way. */
  came(id: string, friend: string, came: Came, quiet = false): FriendsCopy | undefined {
    const joined = this.#joined.get(id);
    const pair = joined?.pair(friend);
    if (!joined || !pair || pair.open) return undefined;
    if ("message" in came && came.message.kind === "app.said") {
      this.said(joined, pair, came.message.yes);
      return undefined;
    }
    const why = "problem" in came ? came.problem : "unknown";
    // They may say it yet: their answer is a message of its own then.
    if (why === "late") return undefined;
    this.#drop(joined, friend);
    if (!quiet) this.tell(`problem.${why}`, { name: pair.name }, true);
    return `problem.${why}`;
  }

  /** This person ends it. */
  async stop(joined: Joined): Promise<void> {
    const { id, app, mine, with: pairs } = joined.share;
    this.#over(joined);
    if (!mine) await this.remove(app);
    for (const pair of pairs) await this.stopped(pair.id, id);
  }

  /** Tell `friend` that `share` is over. */
  async stopped(friend: string, share: string): Promise<void> {
    const { ctx, link } = this.deps;
    const until = iso(ctx.wall() + TRIED_MS);
    await link.tell(friend, { kind: "app.stop", share }, until).catch(() => {});
  }

  /** Take a friend's app off this desk. */
  async remove(app: string): Promise<void> {
    await this.deps.core.call("app.remove", { app, scope: MANAGE }).catch(() => {});
  }

  /** The person erased their friends: nothing is used together, and friends' apps go. */
  async clear(): Promise<void> {
    await this.#ready;
    this.#offers.clear();
    for (const joined of this.list()) {
      this.#over(joined);
      if (!joined.share.mine) await this.remove(joined.share.app);
    }
  }

  /** The desk ends; the next run goes on. */
  dispose(): void {
    this.#off();
    for (const joined of this.list()) joined.stop(true);
    this.#joined.clear();
  }

  /** The page friends have of `app` is that of `revision`. */
  has(app: string, revision: number): void {
    this.#sent.set(app, Math.max(revision, this.#sent.get(app) ?? 0));
  }

  /** What came of something the person asked for, on her island for a moment. */
  done(line: string, problem = false): void {
    const { store, ticker } = this.deps.ctx;
    const ring = problem ? "problem" : "done";
    farFor(store).show({ ring, line: plainly(line), desk: true }, ENDED_MS, ticker);
  }

  t(key: FriendsCopy, params?: Record<string, string>): string {
    return friendsText(this.deps.ctx.store.get().lang, key, params);
  }

  tell(key: FriendsCopy, params: Record<string, string>, problem = false): void {
    this.deps.tell(plainly(this.t(key, params)), problem);
  }

  #take(joined: Joined, { id, open }: Pair, message: FriendAppChange): boolean {
    // Their yes is still on its way.
    if (!open) this.said(joined, joined.pair(id) as Pair, true);
    const { n, on, data, by } = message;
    return joined.take(id, { n, on, data }, joined.share.mine ? undefined : by);
  }

  /** The friend `id` ended it: the owner, or one this person's app is used with. */
  async #ended(share: string, id: string): Promise<void> {
    const joined = this.#joined.get(share);
    const pair = joined?.pair(id);
    if (!joined || !pair) return;
    const { mine, name: app } = joined.share;
    await this.#gone(share, id);
    this.tell(mine ? "app.theyLeft" : "app.theyStopped", { app, name: pair.name });
  }

  async #gone(share: string, id: string): Promise<void> {
    const joined = this.#joined.get(share);
    if (!joined?.pair(id)) return;
    this.#drop(joined, id);
    if (!joined.share.mine) await this.remove(joined.share.app);
  }

  #drop(joined: Joined, id: string): void {
    if (!joined.drop(id)) this.#over(joined);
  }

  #over(joined: Joined): void {
    joined.stop();
    this.#joined.delete(joined.share.id);
    this.shares.drop(joined.share.id);
  }

  async #removed(app: string): Promise<void> {
    await this.#ready;
    const joined = this.list().filter(({ share }) => share.app === app);
    for (const one of joined) await this.stop(one);
  }

  /** The owner changed the app itself: friends get its new page. */
  async #updated(app: string, revision: number): Promise<void> {
    await this.#ready;
    if (revision <= (this.#sent.get(app) ?? 0)) return;
    this.has(app, revision);
    const { ctx, link } = this.deps;
    for (const { share, now } of this.list()) {
      if (share.app !== app || !share.mine) continue;
      const message = await this.page(share, now).catch(() => undefined);
      const until = iso(ctx.wall() + TRIED_MS);
      for (const { id, open } of message ? share.with : [])
        if (message && open) await link.tell(id, message, until).catch(() => {});
    }
  }

  /** The app of `share` as it goes to a friend, with what it keeps `now`. */
  async page({ id: share, app, name }: Omit<Share, "with">, now: Data) {
    const { manifest, files } = await this.deps.core.call("app.source", { app, scope: MANAGE });
    const { width, height } = manifest.surfaces?.[0]?.window?.size ?? { width: 480, height: 560 };
    const { icon } = manifest;
    return {
      kind: "app.open" as const,
      share,
      name,
      ...(icon ? { icon } : {}),
      width,
      height,
      files: files as [(typeof files)[number], ...typeof files],
      data: now,
    };
  }

  async #load(): Promise<void> {
    const left = await this.shares.load();
    if (left.length === 0) return;
    const { core, link } = this.deps;
    const { apps } = await core.call("app.list", { scope: MANAGE });
    const there = new Set(apps.map(({ id }) => id));
    for (const { share, states, offer } of left) {
      const [first] = share.with;
      if (!share.mine && first && !first.open) {
        if (offer) this.#offers.again(share, first, offer);
        else this.shares.drop(share.id);
        continue;
      }
      if (!there.has(share.app) || !this.stores) {
        this.shares.drop(share.id);
        for (const { id } of share.with) await this.stopped(id, share.id);
        continue;
      }
      const joined = this.join(share, await this.#kept(share));
      for (const pair of share.with) {
        joined.offer(pair, states.get(pair.id) ?? evenOn({}));
        if (pair.open) joined.open(pair.id, true);
        else if (pair.task)
          void link.follow(pair.task).then((came) => this.came(share.id, pair.id, came));
      }
    }
  }

  /** What the app keeps, by the keys that are known. */
  async #kept({ app, keys }: Share): Promise<Data> {
    const data: Data = {};
    for (const key of keys) data[key] = await this.stores?.read(app, key).catch(() => undefined);
    return data;
  }
}
