/**
 * A friend's Eris asks this person's for a time (ADR 0963). She answers by herself which of the
 * offered times suit, when the person lets this friend know that, and nothing else of their
 * calendar; otherwise, and when a friend asks very often, she asks the person first. A time and
 * place to settle on is always the person's to say. It goes in their calendar only after their own
 * yes and the friend's word that both said it.
 */
import type {
  Friend,
  FriendMeetFree,
  FriendMeetSettle,
  FriendsMessageData,
} from "@endue-ai/bridge";
import type { Asks } from "../eris/asks";
import type { TaskHandle } from "../eris/tasks";
import type { ShellCtx } from "../shell/context";
import { iso, plainly } from "./asker";
import { friendsText } from "./copy";
import type { Diary } from "./diary";
import type { Link } from "./link";
import type { Meet, Meets } from "./meets";
import { Shown } from "./shown";
import type { Week } from "./week";
import { suits, unwired, wired } from "./windows";
import { doneLine, freeLine, fullTime, timesLine } from "./words";

/** How often one friend's Eris is told free times in a day before the person is asked again. */
export const TOLD_MOST = 10;
const DAY = 86_400_000;
/** After the person's yes she says that the friend's is awaited, unless it is made by then. */
export const AWAITED_MS = 1500;

export interface AskedDeps {
  ctx: Pick<ShellCtx, "store" | "ticker" | "wall">;
  asks: Pick<Asks, "add" | "drop">;
  link: Pick<Link, "reply" | "tell">;
  diary: Diary;
  meets: Meets;
  week: Week;
  /** The person is at the computer: a friend who waits is asked about at once. */
  here(): boolean;
  /** A task of hers, for the panel. */
  track(line: string): TaskHandle;
  tell(line: string, problem: boolean): void;
  /** The friend answered an appointment this Eris asked for (`asker.ts`). */
  answered(meet: string, from: string, yes: boolean): void;
}

interface Going {
  shown: Shown;
  task: TaskHandle;
}

export class AskedFor {
  readonly #deps: AskedDeps;
  readonly #going = new Map<string, Going>();
  readonly #told = new Map<string, number[]>();

  constructor(deps: AskedDeps) {
    this.#deps = deps;
  }

  async heard({ task, from, message }: FriendsMessageData): Promise<void> {
    const { link, answered } = this.#deps;
    switch (message.kind) {
      case "meet.free":
        return this.#free(task, from, message);
      case "meet.settle":
        return this.#settle(task, from, message);
      case "meet.said":
        answered(message.meet, from.id, message.yes);
        return void link.reply(task, { kind: "ok" });
      case "meet.kept":
        void link.reply(task, { kind: "ok" });
        return this.#kept(message.meet, from.id, message.kept);
      default:
        return void link.reply(task, "no");
    }
  }

  /** Ask again what the last run of the desk asked and nobody answered. */
  resume(meet: Meet): void {
    if (meet.me === undefined) this.#question(meet);
  }

  /** Nothing of it any more: the person erased their friends. */
  forget({ id }: Meet): void {
    this.#deps.asks.drop(this.#askId(id));
    this.#deps.week.clear();
    this.#end(id, "");
  }

  async #free(task: string, from: Friend, message: FriendMeetFree): Promise<void> {
    const { ctx, link, diary, week } = this.#deps;
    const { what, minutes } = message;
    const now = ctx.wall();
    const offered = message.free.map(unwired).filter((span) => span.end > now);
    if (!(await this.#may(task, from, message))) return void link.reply(task, "no");
    const [first, last] = [offered[0], offered.at(-1)];
    const span = { start: first?.start ?? now, end: last?.end ?? now };
    const busy = await diary.busy(span);
    // Without the calendar she knows nothing to tell.
    if (!busy) return void link.reply(task, "no");
    const times = suits(offered, { what, minutes }, busy, now);
    void link.reply(task, { kind: "meet.times", meet: message.meet, times: times.map(wired) });
    if (!first || !last) return;
    const { shown } = this.#begin(message.meet, from, what);
    const lang = this.#lang();
    const asked = { from: first.start, to: last.start };
    void week.show(times, false);
    await shown.say(freeLine(lang, what, offered, asked, now));
    await shown.say(timesLine(lang, offered, times), true);
    if (times.length > 0) return;
    await shown.read();
    this.#end(message.meet, "");
  }

  async #settle(task: string, from: Friend, message: FriendMeetSettle): Promise<void> {
    const { ctx, link, meets, week } = this.#deps;
    const { meet: id, what, place } = message;
    const time = unwired(message.time);
    const known = meets.get(id, from.id);
    // The same question once more: the answer that was given stands.
    if (known && known.time.start === time.start && known.me !== undefined)
      return void link.reply(task, { kind: "meet.said", meet: id, yes: known.me });
    if (time.start <= ctx.wall() || (!known && meets.get(id)))
      return void link.reply(task, { kind: "meet.said", meet: id, yes: false });
    void link.reply(task, "waiting");
    const meet = meets.put({
      id,
      mine: false,
      friend: { id: from.id, name: from.name },
      what,
      time,
      ...(place ? { place: place.replace(/[*_`<>[\]]/gu, "") } : {}),
      task,
    });
    const { shown } = this.#begin(id, from, what);
    await shown.read();
    week.choose(time);
    this.#question(meet);
  }

  #question(meet: Meet): void {
    const { asks, here } = this.#deps;
    const { friend, what, time, place } = meet;
    const { name } = friend;
    this.#going.get(meet.id)?.shown.end();
    this.#deps.week.away();
    const lang = this.#lang();
    const line = this.#t("ask.theirs", {
      name,
      what: this.#t(`what.${what}`),
      time: fullTime(lang, time, place, what !== "dinner"),
    });
    asks.add({
      id: this.#askId(meet.id),
      kind: "held",
      tier: 2,
      urgent: here(),
      from: this.#t("who.theirs", { name }),
      line: plainly(line),
      replies: { yes: "", no: this.#t("answered.no", { name }) },
      island: { state: this.#t("asking"), line, yes: this.#t("yes"), no: this.#t("no") },
      yes: () => this.#mine(meet.id, true),
      no: () => this.#mine(meet.id, false),
    });
  }

  async #mine(id: string, yes: boolean): Promise<void> {
    const { ctx, link, meets, week, tell } = this.#deps;
    const meet = meets.change(id, { me: yes });
    if (!meet) return;
    const { friend, time, task } = meet;
    const said = { kind: "meet.said", meet: id, yes } as const;
    if (!yes) {
      meets.drop(id);
      week.clear();
      this.#end(id, "");
    } else
      ctx.ticker.after(AWAITED_MS, () => {
        const waits = meets.get(id);
        if (waits?.me) tell(this.#t("answered.yes", { name: friend.name }), false);
      });
    // The way back may have closed while the person thought: then it is a message of its own.
    if (!task || !(await link.reply(task, said)))
      await link.tell(friend.id, said, iso(time.start)).catch(() => {});
  }

  /** The friend's Eris says whether it is made. Never without this person's own yes. */
  async #kept(id: string, from: string, kept: boolean): Promise<void> {
    const { ctx, asks, meets, week, diary, tell } = this.#deps;
    const meet = meets.get(id, from);
    if (!meet || meet.mine || (kept && !meet.me)) return;
    meets.drop(id);
    asks.drop(this.#askId(id));
    const lang = this.#lang();
    const { friend, time, place } = meet;
    const { name } = friend;
    const saved = kept && (await diary.save(meet));
    week.clear();
    const line = kept
      ? doneLine(lang, name, time, ctx.wall(), place)
      : this.#t("off", { name, time: fullTime(lang, time, place) });
    this.#end(id, line);
    tell(kept && !saved ? `${line} ${this.#t("notInCalendar")}` : line, false);
  }

  /** Whether this friend's Eris is told: by the person's setting, or their word now. */
  async #may(task: string, from: Friend, { what }: FriendMeetFree): Promise<boolean> {
    const { ctx, asks, link, here } = this.#deps;
    const now = ctx.wall();
    const told = (this.#told.get(from.id) ?? []).filter((at) => now - at < DAY);
    this.#told.set(from.id, [...told, now].slice(-TOLD_MOST - 1));
    if (from.freeTimes && told.length < TOLD_MOST) return true;
    void link.reply(task, "waiting");
    const { name } = from;
    const line = this.#t("ask.times", { name, what: this.#t(`what.${what}`) });
    return new Promise((resolve) => {
      asks.add({
        // One question per friend: a newer one takes its place.
        id: `held:friend-times-${from.handle}`,
        kind: "held",
        tier: 2,
        urgent: here(),
        from: this.#t("who.theirs", { name }),
        line,
        replies: { yes: "" },
        island: { state: this.#t("asking"), line, yes: this.#t("yes"), no: this.#t("no") },
        yes: () => resolve(true),
        no: () => resolve(false),
      });
    });
  }

  /** What the two Erises say about `id`, shown as it goes and kept in a task of hers. */
  #begin(id: string, from: Friend, what: FriendMeetFree["what"]): Going {
    const known = this.#going.get(id);
    if (known) return known;
    const { ctx, track } = this.#deps;
    const { name } = from;
    const state = this.#t("state.asked", { name });
    const task = track(state);
    const going = { task, shown: new Shown(ctx, { name, what }, state, task.key) };
    this.#going.set(id, going);
    return going;
  }

  #end(id: string, line: string): void {
    const going = this.#going.get(id);
    if (!going) return;
    this.#going.delete(id);
    going.shown.end();
    going.task.end({ text: line });
  }

  #askId(id: string): string {
    return `held:friend-asks-${id}`;
  }

  #lang() {
    return this.#deps.ctx.store.get().lang;
  }

  #t(key: Parameters<typeof friendsText>[1], params?: Parameters<typeof friendsText>[2]): string {
    return friendsText(this.#lang(), key, params);
  }
}
