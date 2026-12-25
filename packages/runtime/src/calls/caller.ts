/**
 * Eris calls somebody for the person (ADR 0966), one call at a time, from the question whether she
 * may to what came of it. Nothing is dialled before the person said yes to this call: the question
 * names whom she calls, the number and where it was found, and that she says she is an AI. Her first
 * words are fetched while it rings, so a call she could not speak in is never placed. The person's
 * stop, wherever they say it, hangs up.
 */
import type { CallEnd, Language } from "@endue-ai/bridge";
import type { Asks } from "../eris/asks";
import type { CloudMissReason, CloudVoiceHost } from "../eris/cloud-voice";
import type { HudFact } from "../eris/hud-view";
import type { Answer, AskRequest } from "../propose/asker";
import type { ShellCtx } from "../shell/context";
import { type CallsCopy, callsText } from "./copy";
import type { Booking, Errand } from "./errand";
import { type Core, type Placed, place, regionOf } from "./link";
import { bookedLine, peopleSaid, placeSaid, whoParams } from "./said";
import { Shown } from "./shown";
import { type End, Talk, type Why } from "./talk";
import type { CallVoice } from "./voice";

/** What came of a call. */
export interface Outcome {
  /** Somebody answered and she talked with them. */
  called: boolean;
  booked?: Booking;
  /** The one sentence she says of it. */
  say: string;
}

export type Stage = "consent" | "calling";

export interface CallerDeps {
  ctx: Pick<ShellCtx, "store" | "ticker" | "wall">;
  core: Core;
  asks: Pick<Asks, "add" | "drop">;
  cloud: Pick<CloudVoiceHost, "ready"> | undefined;
  voice: CallVoice | undefined;
  ask(request: AskRequest): Promise<Answer>;
  /** Put a booking in the person's calendar; false when it did not go in. */
  save(errand: Errand, booking: Booking): Promise<boolean>;
}

/** The words she says in a call whatever it is for, fetched while it rings. */
const ALWAYS = ["hold", "moment", "bye", "later", "hearMe", "holding"] as const;

/** Why nothing came of a call: `not.*` of the catalogs. */
type Not =
  | Why
  | "declined"
  | "unanswered"
  | "unpressed"
  | "noVoice"
  | "noLine"
  | "notCalled"
  | "busy";

/** Why a call ended before somebody talked with her. */
const ENDED: Record<CallEnd, Not> = {
  hung_up: "unanswered",
  stopped: "stopped",
  unanswered: "unanswered",
  unpressed: "unpressed",
  long: "cut",
  voice: "noVoice",
  failed: "noLine",
};

/** The person's clock as the prompt says it: "2026-12-24T14:24 (Thursday)". */
export function clockOf(ms: number): string {
  const at = new Date(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  const weekday = new Intl.DateTimeFormat("en", { weekday: "long" }).format(at);
  return `${day}T${two(at.getHours())}:${two(at.getMinutes())} (${weekday})`;
}

export class Caller {
  readonly #deps: CallerDeps;
  #finding: Shown | undefined;
  /** Ends the call that is on, or the question about it; none while nothing is. */
  #stop: (() => void) | undefined;
  #n = 0;

  constructor(deps: CallerDeps) {
    this.#deps = deps;
  }

  /** She looks for the number of `errand`'s place. */
  find(errand: Pick<Errand, "who" | "where">, task?: number): void {
    this.#found();
    this.#finding = new Shown(this.#deps.ctx, errand, task);
    this.#finding.finding();
  }

  /** What keeps her from calling, in a sentence to the person; for `number` too, when it is known. */
  async refusal(number: string): Promise<{ say: string } | { fact: HudFact }> {
    const { core, cloud, voice } = this.#deps;
    if (this.#stop) return { say: this.#t("not.busy") };
    const params = number ? { number, region: this.#region() } : {};
    const check = await core.call("call.check", params).catch(() => undefined);
    // A number that is never called is said first: what is missing here does not matter then.
    if (check?.refused) return { say: this.#t(`refused.${check.refused}`) };
    const [need] = check ? check.needs : (["unsupported"] as const);
    if (need) return { say: this.#t(`needs.${need}`) };
    if (!voice || !(await cloud?.ready().catch(() => false)))
      return { say: this.#t("needs.signedOut") };
    const label = check?.shown ?? number;
    return { fact: check?.abroad ? { label, value: this.#t("abroad") } : { label } };
  }

  /** Hang up, or take the question whether she may call back; false when there is neither. */
  stop(): boolean {
    this.#stop?.();
    return this.#stop !== undefined;
  }

  /** Ask, call and talk; `fact` is the number as the question shows it. */
  async run(
    errand: Errand,
    fact: HudFact,
    how: { task?: number; stage?(stage: Stage): void } = {},
  ): Promise<Outcome> {
    this.#found();
    if (this.#stop) return this.#not(errand, "busy");
    how.stage?.("consent");
    // Her first words are asked for while the person reads the question.
    const words = this.#ahead(errand);
    if (!(await this.#may(errand, fact))) return this.#not(errand, "declined");
    how.stage?.("calling");
    const { ctx } = this.#deps;
    const shown = new Shown(ctx, errand, how.task);
    shown.waits("calling");
    try {
      const { why, outcome } = await this.#call(errand, shown, words);
      if (!why) return outcome;
      if (why === "signedOut") shown.end();
      else shown.done(outcome.say, [], why !== "stopped");
      return outcome;
    } finally {
      this.#stop = undefined;
    }
  }

  async #call(
    errand: Errand,
    shown: Shown,
    words: Promise<CloudMissReason | undefined>,
  ): Promise<{ outcome: Outcome; why?: Not | "signedOut" }> {
    let stopped = false;
    let over: (reason: CallEnd) => void = () => {};
    let answered: () => void = () => {};
    const picked = new Promise<CallEnd | "talking">((resolve) => {
      over = resolve;
      answered = () => resolve("talking");
    });
    let placed: Placed | undefined;
    this.#stop = () => {
      stopped = true;
      placed?.end();
      over("stopped");
    };
    const failed = (why: Not) => ({
      outcome: this.#not(errand, why),
      why,
    });
    const missed = await words;
    if (stopped) return failed("stopped");
    if (missed === "signed_out") {
      const say = this.#t("needs.signedOut");
      return { outcome: { called: false, say }, why: "signedOut" };
    }
    if (missed) return failed("notCalled");
    let talk: Talk | undefined;
    const { number, lang } = errand;
    try {
      placed = await place(
        this.#deps.core,
        { number, region: this.#region(), lang },
        {
          waits: (state) => shown.waits(state),
          answered,
          heard: (n, text, final) => talk?.heard(n, text, final),
          ended: (reason) => {
            over(reason);
            const why = reason === "stopped" || reason === "failed" ? reason : "cut";
            talk?.over(why);
          },
        },
      );
    } catch {
      return failed("notCalled");
    }
    if (stopped) placed.end();
    const now = await picked;
    if (now !== "talking") return failed(ENDED[now]);
    shown.answered();
    const { out, end } = placed;
    return new Promise((resolve) => {
      const settled = (ended: End) => void this.#after(errand, shown, ended, resolve);
      talk = this.#talk(errand, shown, out, settled);
      void talk
        .run()
        .catch(() => settled({ kind: "not", why: "failed" }))
        .then(end);
    });
  }

  #talk(errand: Errand, shown: Shown, out: Placed["out"], settled: (end: End) => void): Talk {
    const { ctx, voice, ask } = this.#deps;
    return new Talk(
      {
        lang: () => this.#lang(),
        now: () => ({ text: clockOf(ctx.wall()), ms: ctx.wall() }),
        say: (text) => voice?.say(text, errand.lang, out) ?? Promise.resolve(false),
        ask,
        person: (question, choices) => this.#person(question, choices, shown),
        after: (ms, run) => ctx.ticker.after(ms, run),
        shown: (lines) => shown.says(lines),
        settled,
      },
      errand,
    );
  }

  /** What came of the talk stands: it shows and goes in the calendar while she says goodbye. */
  async #after(
    errand: Errand,
    shown: Shown,
    end: End,
    resolve: (made: { outcome: Outcome }) => void,
  ): Promise<void> {
    if (end.kind === "not") {
      const outcome = { ...this.#not(errand, end.why), called: true };
      shown.done(outcome.say, [], end.why !== "stopped");
      return resolve({ outcome });
    }
    const { who, where } = errand;
    const lang = this.#lang();
    if (end.kind !== "booked") {
      shown.done(end.summary || this.#t("not.stopped"), [
        { label: [who, where].filter(Boolean).join(" · ") },
      ]);
      return resolve({ outcome: { called: true, say: end.summary || this.#t("not.stopped") } });
    }
    const { booking } = end;
    const people = booking.people ?? errand.booking?.people;
    const name = booking.name ?? errand.booking?.name;
    const value = [people && peopleSaid(lang, people), name].filter(Boolean).join(" · ");
    const whole = { ...booking, ...(people ? { people } : {}), ...(name ? { name } : {}) };
    const line = bookedLine(lang, booking, this.#deps.ctx.wall());
    shown.done(line, [
      { label: [who, where].filter(Boolean).join(" · "), ...(value ? { value } : {}) },
    ]);
    const saved = await this.#deps.save(errand, whole).catch(() => false);
    const said = line.replaceAll("**", "");
    const say = saved ? said : `${said} ${this.#t("notInCalendar")}`;
    resolve({ outcome: { called: true, booked: whole, say } });
  }

  /** What she says in every call and first in this one; why her voice does not say it, if it does not. */
  async #ahead({ first, lang }: Errand): Promise<CloudMissReason | undefined> {
    const { voice } = this.#deps;
    if (!voice) return "signed_out";
    const missed = await Promise.all([
      voice.ready(callsText(lang, "greeting"), lang),
      voice.ready(first, lang),
    ]);
    const why = missed.find(Boolean);
    if (!why) for (const key of ALWAYS) void voice.ready(callsText(lang, key), lang);
    return why;
  }

  /** Whether the person lets her call: asked for each call. */
  #may(errand: Errand, fact: HudFact): Promise<boolean> {
    const { asks } = this.#deps;
    const lang = this.#lang();
    const { from } = errand;
    const line = this.#t("consent", { who: placeSaid(lang, errand) });
    const value = fact.value ?? from;
    this.#n += 1;
    const id = `held:call-may-${this.#n}`;
    return new Promise((resolve) => {
      this.#stop = () => {
        asks.drop(id);
        resolve(false);
      };
      asks.add({
        id,
        kind: "held",
        tier: 2,
        urgent: true,
        line,
        replies: { yes: "", no: "" },
        island: {
          state: this.#t("asking"),
          line,
          facts: [{ label: fact.label, ...(value ? { value } : {}) }],
          yes: this.#t("yes"),
          no: this.#t("no"),
        },
        yes: () => resolve(true),
        no: () => resolve(false),
      });
    }).then((yes) => {
      this.#stop = undefined;
      return yes === true;
    });
  }

  /** What there is to decide, asked while she holds the line. */
  #person(question: string, choices: string[], shown: Shown) {
    const { asks } = this.#deps;
    this.#n += 1;
    const id = `held:call-asks-${this.#n}`;
    const answer = new Promise<string | undefined>((resolve) => {
      asks.add({
        id,
        kind: "held",
        tier: 2,
        urgent: true,
        line: question,
        replies: { yes: "" },
        island: { state: () => shown.state(), line: question, choices },
        reply: (line) => resolve(line),
      });
    });
    return { answer, drop: () => asks.drop(id) };
  }

  #not(errand: Errand, why: Not): Outcome {
    const say = callsText(this.#lang(), `not.${why}`, whoParams(this.#lang(), errand.who));
    return { called: false, say };
  }

  #found(): void {
    this.#finding?.end();
    this.#finding = undefined;
  }

  #region(): string {
    return regionOf(this.#lang());
  }

  #lang(): Language {
    return this.#deps.ctx.store.get().lang;
  }

  #t(key: CallsCopy, params?: Parameters<typeof callsText>[2]): string {
    return callsText(this.#lang(), key, params);
  }
}
