/**
 * An app a friend wants to use together with this person (ADR 0964). The person is asked first, on
 * her island, with whose it is, the first things in it and what it cannot do; until they say yes
 * nothing of it is saved as an app or runs. Then it is one of the desk's own kind, inside `local.`,
 * with the friend's name, without permissions or commands whatever the friend's desk sent: it
 * reaches its own data and nothing else. A friend asks one thing at a time.
 */
import type { AppManifest, Friend, FriendAppOpen } from "@endue-ai/bridge";
import { tag } from "../../eris-make/model";
import { openApp } from "../../eris-make/open";
import { iso, plainly } from "../asker";
import { fewOf } from "./few";
import { opens } from "./says";
import { evenOn, type Pair, type Share, TRIED_MS } from "./shares";
import type { Together } from "./together";

const MANAGE = { permission: "app:manage" } as const;

interface Offer {
  share: Share;
  pair: Pair;
  message: FriendAppOpen;
}

/** A name of theirs without what the island draws. */
const clean = (name: string) => name.replace(/[*_`<>[\]\s]+/gu, " ").trim();
const idOf = (friend: string) => `held:friend-app-${friend.slice(friend.lastIndexOf(":") + 1)}`;

export class Offers {
  readonly #together: Together;
  /** By friend. */
  readonly #open = new Map<string, Offer>();

  constructor(together: Together) {
    this.#together = together;
  }

  /** `from` offers an app, in the message `task`. */
  async ask(task: string, from: Friend, message: FriendAppOpen): Promise<void> {
    const { deps, shares } = this.#together;
    const { link } = deps;
    const before = this.#open.get(from.id);
    if (before) this.#drop(before);
    const slot = shares.slot();
    const name = clean(message.name);
    if (slot === undefined || !name) return void link.reply(task, "no");
    void link.reply(task, "waiting");
    const pair = { id: from.id, name: from.name, slot, open: false, task };
    const app = `local.shared-${tag(message.share)}`;
    const share = { id: message.share, app, name, mine: false, keys: [], with: [pair] };
    shares.put(share);
    shares.offer(slot, message);
    this.again(share, pair, message);
  }

  /** Ask the person, now or again after a restart. */
  again(share: Share, pair: Pair, message: FriendAppOpen): void {
    const { deps } = this.#together;
    const { asks, here } = deps;
    const offer = { share, pair, message };
    this.#open.set(pair.id, offer);
    const { name } = pair;
    const t = this.#together.t.bind(this.#together);
    const line = t("app.offer", { app: share.name, name });
    const has = fewOf(message.data);
    asks.add({
      id: idOf(pair.id),
      kind: "held",
      tier: 2,
      urgent: here(),
      from: t("who.theirs", { name }),
      line: plainly(line),
      replies: { yes: "", no: t("app.keptShut") },
      island: {
        state: t("asking"),
        line,
        facts: [
          ...(has ? [{ label: t("app.has"), value: has }] : []),
          { label: t("app.cannot"), value: t("app.cannotWhat") },
        ],
        yes: t("app.open"),
        no: t("app.notNow"),
      },
      reads: (said) => opens(said, deps.ctx.store.get().lang),
      yes: () => this.#yes(offer),
      no: () => this.#no(offer),
    });
  }

  /** The friend `id` took back `share` before the person said anything. */
  withdrawn(share: string, id: string): void {
    const offer = this.#open.get(id);
    if (offer?.share.id === share) this.#drop(offer);
  }

  /** Who is no friend any more offers nothing. */
  known(friends: ReadonlySet<string>): void {
    for (const offer of [...this.#open.values()])
      if (!friends.has(offer.pair.id)) this.#drop(offer);
  }

  clear(): void {
    this.known(new Set());
  }

  /** Save what the friend sent as the app `id`. */
  async save(id: string, app: string, friend: string, message: FriendAppOpen): Promise<void> {
    const { t, deps } = this.#together;
    const { width, height, icon, files } = message;
    const name = t.call(this.#together, "app.title", { app, name: friend });
    const manifest: AppManifest = {
      id,
      name,
      version: "0.1.0",
      kind: "ui",
      entry: "index.html",
      ...(icon ? { icon } : {}),
      surfaces: [
        {
          id: "main",
          title: name,
          placement: "center",
          window: { size: { width, height }, opens: "canvas" },
        },
      ],
    };
    await deps.core.call("app.save", { manifest, files, scope: MANAGE });
  }

  async #yes(offer: Offer): Promise<void> {
    const { share, pair, message } = offer;
    const together = this.#together;
    const { deps, stores, shares } = together;
    this.#open.delete(pair.id);
    try {
      if (!stores) throw new Error("This desk shows no apps.");
      await this.save(share.app, share.name, pair.name, message);
      for (const [key, value] of Object.entries(message.data))
        await stores.write(share.app, key, value);
    } catch {
      shares.drop(share.id);
      await together.remove(share.app);
      if (pair.task) void deps.link.reply(pair.task, "no");
      return together.tell("app.cannotOpen", { name: pair.name }, true);
    }
    shares.offer(pair.slot);
    const joined = together.join({ ...share, keys: Object.keys(message.data) }, message.data);
    joined.offer(pair, evenOn(message.data));
    joined.open(pair.id);
    await this.#answer(offer, true);
    await openApp(deps.ctx.runtime.commands, share.app);
    together.tell("app.using", { name: pair.name });
  }

  async #no(offer: Offer): Promise<void> {
    this.#open.delete(offer.pair.id);
    this.#together.shares.drop(offer.share.id);
    await this.#answer(offer, false);
  }

  /** The way back may have closed while the person thought: then it is a message of its own. */
  async #answer({ share, pair }: Offer, yes: boolean): Promise<void> {
    const { ctx, link } = this.#together.deps;
    const said = { kind: "app.said", share: share.id, yes } as const;
    if (pair.task && (await link.reply(pair.task, said))) return;
    await link.tell(pair.id, said, iso(ctx.wall() + TRIED_MS)).catch(() => {});
  }

  #drop({ share, pair }: Offer): void {
    this.#open.delete(pair.id);
    this.#together.deps.asks.drop(idOf(pair.id));
    this.#together.shares.drop(share.id);
    if (pair.task) void this.#together.deps.link.reply(pair.task, "no");
  }
}
