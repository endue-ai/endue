/**
 * This person's Eris asks a friend's for a time to meet (ADR 0963). She asks first whether she may,
 * saying what she would tell; then the two Erises settle on a time by themselves, as only free
 * times go across; then both people are asked at the same moment, and it is made only once both
 * said yes. Whatever the friend's Eris answers is looked at as times and yeses: a time that was not
 * offered is no answer. An appointment being asked about is kept (`meets.ts`), so a restart, or a
 * friend who answers an hour later, goes on from there.
 */
import type { Friend, FriendMeetWhat, FriendMessage } from "@endue-ai/bridge";
import type { Asks } from "../eris/asks";
import type { ShellCtx } from "../shell/context";
import { friendsText } from "./copy";
import type { Diary } from "./diary";
import type { Came, Link } from "./link";
import type { Meet, Meets } from "./meets";
import { Shown } from "./shown";
import type { Week } from "./week";
import { type Span, unwired, wired, within } from "./windows";
import { doneLine, freeLine, fullTime, settleLine, timesLine } from "./words";

/** A yes to asking one friend lasts for the next question about it: "then Thursday?". */
const CONSENT_MS = 10 * 60_000;

/** What the person wants, with the times they are free for it. */
export interface Plan {
  friend: Friend;
  what: FriendMeetWhat;
  minutes: number;
  place?: string;
  free: Span[];
  /** The days that were looked at. */
  asked: { from: number; to: number };
}

export interface Outcome {
  made: boolean;
  /** The one sentence she says of it. */
  say: string;
  /** Other times that suit both, when this one did not. */
  others?: Span[];
}

/** Whose answer is waited for: this person's on asking at all, their Eris's, both people's, or the
 * friend's alone, once this person said yes. */
export type Stage = "consent" | "eris" | "both" | "friend";

export interface AskerDeps {
  ctx: Pick<ShellCtx, "store" | "ticker" | "wall">;
  asks: Pick<Asks, "add" | "drop">;
  link: Pick<Link, "ask" | "follow" | "tell">;
  diary: Pick<Diary, "save">;
  meets: Meets;
  week: Week;
  /** Her word on what ended after she stopped waiting for it. */
  tell(line: string, problem: boolean): void;
}

/** A sentence without the marks the island draws. */
export const plainly = (line: string): string => line.replaceAll("**", "");
export const iso = (ms: number): string => new Date(ms).toISOString();

export class Asker {
  readonly #deps: AskerDeps;
  readonly #open = new Map<string, { end(outcome: Outcome): void; stage(stage: Stage): void }>();
  readonly #shown = new Map<string, Shown>();
  readonly #allowed = new Map<string, number>();
  #n = 0;

  constructor(deps: AskerDeps) {
    this.#deps = deps;
  }

  /** Ask for `plan`, as part of her task `task`. `stage` hears whose answer is waited for. */
  async run(plan: Plan, how: { task?: number; stage?(stage: Stage): void } = {}): Promise<Outcome> {
    const { friend, what, minutes, free } = plan;
    const { ctx, link, week } = this.#deps;
    const { name } = friend;
    const stage = how.stage ?? (() => {});
    stage("consent");
    if (!(await this.#may(plan))) return { made: false, say: this.#t("declined.mine") };
    stage("eris");
    void week.show(free, true);
    const shown = new Shown(ctx, { name, what }, this.#t("state.matching", { name }), how.task);
    const now = ctx.wall();
    const over = (say: string): Outcome => {
      shown.end();
      week.clear();
      return { made: false, say };
    };
    const id = crypto.randomUUID();
    const mine = shown.say(freeLine(this.#lang(), what, free, plan.asked, now), true);
    const came = await this.#ask(friend.id, {
      kind: "meet.free",
      meet: id,
      what,
      minutes,
      free: free.map(wired) as [ReturnType<typeof wired>, ...ReturnType<typeof wired>[]],
    });
    await mine;
    if ("problem" in came) return over(this.#t(`problem.${came.problem}`, { name }));
    if (came.message.kind !== "meet.times") return over(this.#t("problem.unknown", { name }));
    const times = came.message.times
      .map(unwired)
      .filter((time) => within(time, free) && time.end - time.start === minutes * 60_000);
    await shown.say(timesLine(this.#lang(), free, times));
    const [time, ...others] = times;
    if (!time) {
      await shown.read();
      return over(this.#t("none", { name }));
    }
    const { place } = plan;
    await shown.say(settleLine(this.#lang(), time, place), true);
    week.choose(time);
    await shown.read();
    this.#shown.set(id, shown);
    const meet = { id, mine: true, friend: { id: friend.id, name }, what, time };
    const outcome = await new Promise<Outcome>((end) => {
      this.#open.set(id, { end, stage });
      stage("both");
      void this.#settle(this.#deps.meets.put({ ...meet, ...(place ? { place } : {}) }), link);
    });
    return outcome.made || others.length === 0 ? outcome : { ...outcome, others };
  }

  /** Go on with what the last run of the desk left. */
  resume(meet: Meet): void {
    if (meet.me && meet.them) void this.#make(meet);
    else {
      if (meet.me === undefined) this.#question(meet);
      if (meet.them !== undefined) return;
      if (meet.task) void this.#deps.link.follow(meet.task).then((came) => this.#came(meet, came));
      else void this.#settle(meet, this.#deps.link);
    }
  }

  /** The friend `from` answered in a message of their own, as their Eris's first way had closed. */
  answered(id: string, from: string, yes: boolean): void {
    const meet = this.#deps.meets.get(id, from);
    if (meet?.mine) this.#said(meet, "them", yes);
  }

  /** Nothing of it any more: the person erased their friends. */
  forget(meet: Meet): void {
    this.#over(meet, { made: false, say: "" });
  }

  /** Stop asking whether she may: nobody answered. */
  giveUp(): void {
    this.#deps.asks.drop(this.#consentId());
  }

  /** Both are asked now: the friend by their Eris, the person here. */
  async #settle(meet: Meet, link: AskerDeps["link"]): Promise<void> {
    const { id, friend, what, time, place, me } = meet;
    if (me === undefined) this.#question(meet);
    const message: FriendMessage = {
      kind: "meet.settle",
      meet: id,
      what,
      time: wired(time),
      ...(place ? { place } : {}),
    };
    const asked = await link
      .ask(friend.id, message, { until: iso(time.start) })
      .catch(() => undefined);
    if (!asked) return this.#came(meet, { problem: "offline" });
    this.#deps.meets.change(id, { task: asked.task });
    this.#came(meet, await asked.came);
  }

  #came({ id }: Meet, came: Came): void {
    const meet = this.#deps.meets.get(id);
    if (!meet || meet.them !== undefined) return;
    if ("message" in came && came.message.kind === "meet.said") {
      this.#said(meet, "them", came.message.yes);
      return;
    }
    const { name } = meet.friend;
    const why = "problem" in came ? came.problem : "unknown";
    this.#deps.meets.drop(id);
    this.#over(meet, { made: false, say: this.#t(`problem.${why}`, { name }) });
  }

  #question(meet: Meet): void {
    const { time, place } = meet;
    this.#shown.get(meet.id)?.end();
    this.#deps.week.away();
    const line = this.#t("ask.mine", { time: fullTime(this.#lang(), time, place) });
    this.#deps.asks.add({
      id: this.#askId(meet),
      kind: "held",
      tier: 2,
      urgent: true,
      line: plainly(line),
      replies: { yes: "", no: "" },
      island: {
        state: this.#t("asking"),
        line,
        yes: this.#t("yes"),
        no: this.#t("no"),
      },
      yes: () => this.#mine(meet.id, true),
      no: () => this.#mine(meet.id, false),
    });
  }

  #mine(id: string, yes: boolean): void {
    const meet = this.#deps.meets.get(id);
    if (meet) this.#said(meet, "me", yes);
  }

  #said(before: Meet, who: "me" | "them", yes: boolean): void {
    const { meets, link } = this.#deps;
    const meet = meets.change(before.id, { [who]: yes });
    if (!meet) return;
    if (meet.me && meet.them) return void this.#make(meet);
    if (yes) {
      if (who !== "me") return;
      // Their answer is still to come: the island goes back to the two lines meanwhile.
      this.#shown.get(meet.id)?.again();
      this.#open.get(meet.id)?.stage("friend");
      return;
    }
    meets.drop(meet.id);
    const { id, friend, time } = meet;
    if (who === "me")
      void link
        .tell(friend.id, { kind: "meet.kept", meet: id, kept: false }, iso(time.start))
        .catch(() => {});
    const said = who === "me" ? "declined.mine" : "declined.theirs";
    this.#over(meet, { made: false, say: this.#t(said, { name: friend.name }) });
  }

  /** Both said yes: their Eris hears it, and it goes in this person's calendar. */
  async #make(meet: Meet): Promise<void> {
    const { ctx, link, meets, diary } = this.#deps;
    const { id, friend, time, place } = meet;
    await link
      .tell(friend.id, { kind: "meet.kept", meet: id, kept: true }, iso(time.start))
      .catch(() => {});
    meets.drop(id);
    const saved = await diary.save(meet);
    const line = doneLine(this.#lang(), friend.name, time, ctx.wall(), place);
    const say = saved ? line : `${line} ${this.#t("notInCalendar")}`;
    this.#shown.get(id)?.done(line);
    this.#over(meet, { made: true, say }, true);
  }

  /** It ended: she who waits hears it, else the person does. */
  #over(meet: Meet, outcome: Outcome, shows = false): void {
    const { asks, week, tell } = this.#deps;
    asks.drop(this.#askId(meet));
    if (!shows) this.#shown.get(meet.id)?.end();
    this.#shown.delete(meet.id);
    week.clear();
    const open = this.#open.get(meet.id);
    this.#open.delete(meet.id);
    if (open) open.end(outcome);
    else tell(outcome.say, !outcome.made);
  }

  /** Whether the person lets her ask this friend; asked once for a run of questions. */
  #may({ friend, what }: Plan): Promise<boolean> {
    const { ctx, asks } = this.#deps;
    const key = `${friend.id} ${what}`;
    const until = this.#allowed.get(key) ?? 0;
    if (ctx.wall() < until) return Promise.resolve(true);
    const slot = this.#t(`slot.${what}`);
    const line = this.#t("consent", { name: friend.name, slot });
    this.#n += 1;
    return new Promise((resolve) => {
      asks.add({
        id: this.#consentId(),
        kind: "held",
        tier: 2,
        urgent: true,
        line,
        replies: { yes: "", no: "" },
        island: { state: this.#t("asking"), line, yes: this.#t("yes"), no: this.#t("no") },
        yes: () => {
          this.#allowed.set(key, ctx.wall() + CONSENT_MS);
          resolve(true);
        },
        no: () => resolve(false),
      });
    });
  }

  async #ask(to: string, message: FriendMessage): Promise<Came> {
    const asked = await this.#deps.link.ask(to, message).catch(() => undefined);
    return asked ? asked.came : { problem: "offline" };
  }

  #consentId(): string {
    return `held:friend-may-${this.#n}`;
  }

  #askId(meet: Meet): string {
    return `held:friend-meet-${meet.id}`;
  }

  #lang() {
    return this.#deps.ctx.store.get().lang;
  }

  #t(key: Parameters<typeof friendsText>[1], params?: Parameters<typeof friendsText>[2]): string {
    return friendsText(this.#lang(), key, params);
  }
}
