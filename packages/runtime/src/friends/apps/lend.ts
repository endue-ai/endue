/**
 * This person's Eris shares an app she made with a friend (ADR 0964): which app and which friend
 * were meant, then the person's yes on her island, with what the app does and what it cannot do,
 * then the app goes over with what is in it now. Only apps that reach nothing but their own data
 * go: a friend's yes to one is never a yes to this person's calendar or files.
 */
import type { AppInfo, AppSaveFile, Friend } from "@endue-ai/bridge";
import { farFor } from "../../eris/far";
import { MADE_KEY } from "../../eris-make/commands";
import { openApp } from "../../eris-make/open";
import { withTogether } from "../../eris-make/page-together";
import { reads } from "../../promised/says";
import { sizeOf } from "../../store-value";
import { iso, plainly } from "../asker";
import { SHARE_MOST } from "./end";
import type { Joined } from "./joined";
import { evenOn, SLOTS, TRIED_MS } from "./shares";
import type { Data } from "./side";
import type { Together } from "./together";

const MANAGE = { permission: "app:manage" } as const;
/** What a message to a friend holds, and room for the rest of it. */
const FILES_MOST = 800_000;
/** She just made it: the question says so. */
const MADE_MS = 5 * 60_000;
/** The page is given this long to say what it keeps. */
const PAGE_MS = 3000;
/** "보내는 중" is read before what came of it. */
const SENDING_MS = 800;
/** A friend's Eris that is running has said so by then. */
const THERE_MS = 4000;

const ASK = "held:friend-app-send";

/** What the tool answers the brain. */
export type Lent = { sent: boolean; say?: string; why?: string; [more: string]: unknown };

const bare = (name: string) => name.toLocaleLowerCase().replace(/[\s\-_.]+/gu, "");

/** The app `said` names among those Eris made, by its id or name. */
export async function madeApp(
  { deps }: Together,
  said: string,
): Promise<{ info: AppInfo } | { why: string; apps: string[] }> {
  const { core } = deps;
  const { apps } = await core.call("app.list", { scope: MANAGE });
  const { value } = await core.call("store.get", { key: MADE_KEY });
  const made = new Set(Array.isArray(value) ? value : []);
  const hers = apps.filter(({ id, temporary }) => made.has(id) || temporary);
  const wanted = bare(said);
  const found =
    hers.find(({ id }) => id === said) ??
    hers.find(({ manifest }) => bare(manifest?.name ?? "") === wanted) ??
    hers.find(({ manifest }) => wanted !== "" && bare(manifest?.name ?? "").includes(wanted));
  if (found) return { info: found };
  const names = hers.flatMap(({ id, manifest }) =>
    manifest?.name ? `${manifest.name} (${id})` : [],
  );
  return {
    why: `Eris made no app called ${said}; only those she made can be shared.`,
    apps: names,
  };
}

export class Lend {
  readonly #together: Together;
  #stop: (() => void) | undefined;

  constructor(together: Together) {
    this.#together = together;
  }

  /** Nobody answered the question. */
  giveUp(): void {
    this.#together.deps.asks.drop(ASK);
    this.#stop?.();
  }

  async run(said: string, friend: Friend, keeps = ""): Promise<Lent> {
    const together = this.#together;
    await together.ready();
    const { stores, shares, deps } = together;
    const { core } = deps;
    const { name } = friend;
    if (!stores) return { sent: false, why: "This desk shows no apps." };
    const found = await madeApp(together, said);
    if (!("info" in found)) return { sent: false, ...found };
    const { id: app, manifest, temporary } = found.info;
    const title = manifest?.name ?? app;
    const before = together.list().find(({ share }) => share.mine && share.app === app);
    const known = before?.pair(friend.id);
    if (known) {
      const say = plainly(together.t(known.open ? "app.using" : "app.sent", { name }));
      return { sent: true, already: true, say };
    }
    if (temporary)
      return { sent: false, why: "It is a sketch: keep it first with desk.eris.sketch.keep." };
    if (manifest?.permissions?.length)
      return {
        sent: false,
        why: "This app reaches more than its own data (calendar, files, sites or the like); such an app is not shared.",
      };
    const { files } = await core.call("app.source", { app, scope: MANAGE });
    if (sizeOf(files) > FILES_MOST) return { sent: false, why: "The app is too large to send." };
    if (shares.slot() === undefined)
      return { sent: false, why: `At most ${SLOTS} friends share apps at once: stop one first.` };
    if (!(await this.#may(app, title, name, keeps))) {
      const say = together.t("app.notSent");
      return { sent: false, say };
    }
    return this.#send(app, title, friend, files);
  }

  /** The person's yes, on her island. */
  #may(app: string, title: string, name: string, keeps: string): Promise<boolean> {
    const together = this.#together;
    const { asks, ctx } = together.deps;
    const t = together.t.bind(together);
    const made = together.made(app);
    const fresh = made !== undefined && ctx.wall() - made < MADE_MS;
    const line = t(fresh ? "app.ask" : "app.askLater", { app: title, name });
    this.#stop?.();
    return new Promise((resolve) => {
      this.#stop = () => resolve(false);
      asks.add({
        id: ASK,
        kind: "held",
        tier: 2,
        urgent: true,
        line: plainly(line),
        replies: { yes: "", no: "" },
        island: {
          state: t("asking"),
          line,
          facts: [
            { label: t("app.does"), value: t("app.doesWhat", { keeps: keeps || t("app.keeps") }) },
            { label: t("app.cannot"), value: t("app.cannotWhat") },
          ],
          yes: t("yes"),
          no: t("no"),
        },
        reads: (said) => reads(said, ctx.store.get().lang),
        yes: () => resolve(true),
        no: () => resolve(false),
      });
    });
  }

  async #send(app: string, title: string, friend: Friend, files: AppSaveFile[]): Promise<Lent> {
    const together = this.#together;
    const { deps, shares } = together;
    const { ctx, link } = deps;
    const { id, name } = friend;
    const state = together.t("app.sending");
    const far = farFor(ctx.store);
    far.show({ ring: "working", state, line: "", desk: true }, 60_000, ctx.ticker);
    const read = new Promise<void>((done) => void ctx.ticker.after(SENDING_MS, done));
    const over = async (say: string, problem = false): Promise<Lent> => {
      await read;
      together.done(say, problem);
      return { sent: !problem, say };
    };
    await this.#page(app, files);
    const known = together.list().find(({ share }) => share.mine && share.app === app);
    const now = known?.now ?? (await this.#data(app));
    if (sizeOf(now) > SHARE_MOST)
      return over(together.t("app.tooMuch", { app: title, name }), true);
    const slot = shares.slot();
    if (slot === undefined) return over(together.t("problem.unknown", { name }), true);
    const joined = known ?? this.#join(app, title, now);
    const share = joined.share.id;
    const pair = { id, name, slot, open: false };
    joined.offer(pair, evenOn(now));
    let there = () => {};
    const waiting = new Promise<"there">((done) => {
      there = () => done("there");
    });
    const until = iso(ctx.wall() + TRIED_MS);
    const asked = await together
      .page(joined.share, now)
      .then((message) => link.ask(id, message, { until, waiting: there }))
      .catch(() => undefined);
    if (!asked) {
      const why = together.came(share, id, { problem: "offline" }, true) ?? "problem.offline";
      return over(together.t(why, { name }), true);
    }
    joined.put({ ...(joined.pair(id) ?? pair), task: asked.task });
    // What comes of it soon is told as the answer; what comes later, the desk tells itself.
    let here = true;
    const came = asked.came.then((came) => ({ why: together.came(share, id, came, here) }));
    const late = new Promise<"late">((done) => void ctx.ticker.after(THERE_MS, () => done("late")));
    const first = await Promise.race([waiting, came, late]);
    here = false;
    if (typeof first === "object" && first.why) return over(together.t(first.why, { name }), true);
    return over(plainly(together.t(first === "late" ? "app.later" : "app.sent", { name })));
  }

  #join(app: string, name: string, now: Data): Joined {
    const share = { id: crypto.randomUUID(), app, name, mine: true, keys: [], with: [] };
    return this.#together.join(share, now);
  }

  /** The app's window is there, with a page that knows how to show what a friend changes. */
  async #page(app: string, files: AppSaveFile[]): Promise<void> {
    const together = this.#together;
    const { core, ctx } = together.deps;
    const page = files.find(({ path }) => path === "index.html");
    const text = page && withTogether(page.text);
    if (page && text !== undefined && text !== page.text) {
      const { manifest } = await core.call("app.source", { app, scope: MANAGE });
      const now = files.map((file) => (file === page ? { ...page, text } : file));
      const saved = await core.call("app.save", { manifest, files: now, scope: MANAGE });
      together.has(app, saved.app.revision);
    }
    if (!ctx.runtime.apps?.mounted().includes(app) || !this.#opened(app))
      await openApp(ctx.runtime.commands, app);
  }

  #opened(app: string): boolean {
    return (this.#together.stores?.used(app).pages.size ?? 0) > 0;
  }

  /** What the app keeps, once its page said what it was made with where nothing was saved yet. */
  async #data(app: string): Promise<Data> {
    const { stores, deps } = this.#together;
    if (!stores) return {};
    const { ticker } = deps.ctx;
    stores.share(app, { type: "desk:keep" });
    const whole = () => {
      const { values, pages } = stores.used(app);
      return pages.size > 0 && Object.values(values).every((value) => value !== undefined);
    };
    for (let left = PAGE_MS; left > 0 && !whole(); left -= 100)
      await new Promise<void>((done) => void ticker.after(100, done));
    stores.share(app, { type: "desk:keep" }, true);
    return stores.used(app).values;
  }
}
