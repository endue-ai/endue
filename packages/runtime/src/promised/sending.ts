/**
 * What was prepared in a call, sent on the person's word (ADR 0951). When the call ends her island
 * asks once about all of it: the question, a line per thing with its value or the people it goes
 * to, "send both" or "let me look first". A yes counts down three seconds first and "wait" stops
 * it; nothing goes without a yes. What has no address is never sent and says so. A sent thing's
 * window goes away again when the desk opened it, and a sent meeting is put in the calendar.
 */
import type { BridgeClient, Language, MessageParams } from "@endue-ai/bridge";
import { SEND_PAUSE } from "../eris/ask-approvals";
import type { Ask } from "../eris/asks";
import type { HudFact } from "../eris/hud-view";
import type { Reads } from "../feed/reads";
import type { ShellCtx } from "../shell/context";
import { type PromisedCopy, promisedText, thingsText } from "./copy";
import type { DraftFiles } from "./files";
import { shortWhen, whenText } from "./invite";
import { nameOf, usualCalendar } from "./people";
import type { Prepared, Preparing } from "./preparing";
import { reads } from "./says";
import { keepEdits } from "./sheet";

export const MAIL_SEND = "desk.apple-mail.send";
export const MAIL_DRAFT = "desk.apple-mail.draft";
const CALENDAR_SAVE = "desk.calendar.save";
/** The most seconds a yes counts down: the person already read what goes and said yes to it. */
const PAUSE_MOST = 3;

type Ctx = Pick<ShellCtx, "store" | "runtime" | "ticker" | "wall">;

export interface SendingDeps {
  ctx: Ctx;
  core: Pick<BridgeClient, "call">;
  calendars: Pick<Reads, "allowed" | "query">;
  preparing: Pick<Preparing, "items" | "files" | "meeting">;
  /** The language the others speak: an invitation's mail is in it. */
  theirs(): Language;
  from?: string;
  add(ask: Ask): void;
  /** Her last word on it: on her island and aloud. */
  tell(line: string, problem: boolean): void;
  /** What else to say once it is sent: where the call's summary is, if it was kept. */
  after?(): string | undefined;
}

/** What can go: it is done and has someone to go to. */
export const sendable = (item: Prepared): boolean =>
  item.state === "ready" &&
  item.to.length > 0 &&
  (item.draft !== undefined || item.invite !== undefined);

export class Sending {
  readonly #deps: SendingDeps;

  constructor(deps: SendingDeps) {
    this.#deps = deps;
  }

  /** Ask about everything that was prepared; false when there is nothing to ask about. */
  ask(): boolean {
    const { items } = this.#deps.preparing;
    const made = items.filter((item) => item.state === "ready");
    if (made.length === 0) return false;
    const going = made.filter(sendable);
    if (going.length === 0 || !this.#deps.ctx.runtime.commands.has(MAIL_SEND)) {
      this.#deps.tell(this.#t("draftsSaid"), false);
      return true;
    }
    const count = made.length;
    this.#deps.add({
      id: this.#id("send"),
      kind: "held",
      tier: 2,
      urgent: true,
      line: this.#t("askSaid", { count }),
      reads: (line) => reads(line, this.#lang()),
      replies: { yes: "", no: this.#t("opened") },
      island: {
        state: this.#t("over"),
        line: this.#t("ask", { count }),
        facts: made.map((item) => this.#fact(item)),
        yes: this.#yes(going.length),
        no: this.#t("look"),
      },
      yes: () => this.#count(going),
      no: () => this.#look(going),
    });
    return true;
  }

  /** The things of `items` in the words her question shows them with. */
  #fact(item: Prepared): HudFact {
    const lang = this.#lang();
    const [one] = item.to;
    const others = item.to.length - 1;
    const people = one
      ? others > 0
        ? this.#t("people", { name: nameOf(one), count: others })
        : nameOf(one)
      : this.#t("nobody");
    if (item.invite) {
      const when = shortWhen(lang, item.invite.start);
      return { label: this.#t("invite", { when }), value: people };
    }
    const label = item.draft?.label || item.promise.what;
    return { label, value: (one && item.draft?.value) || people };
  }

  #yes(count: number): string {
    return this.#t(count === 1 ? "sendOne" : count === 2 ? "sendBoth" : "sendAll");
  }

  /** The seconds between the yes and the send, in which "wait" stops it. */
  #count(going: readonly Prepared[]): void {
    const { ctx, add } = this.#deps;
    const set = Number(ctx.runtime.settings.get<number>(SEND_PAUSE, 5)) || 0;
    const seconds = Math.min(PAUSE_MOST, Math.max(0, set));
    if (seconds === 0) {
      void this.#send(going);
      return;
    }
    add({
      id: this.#id("sending"),
      kind: "held",
      tier: 2,
      urgent: true,
      line: this.#t("again"),
      reads: (line) => reads(line, this.#lang()),
      replies: { yes: "", no: this.#t("kept"), held: this.#t("held") },
      island: {
        state: this.#t("over"),
        yes: this.#yes(going.length),
        no: this.#t("dont"),
        counting: { state: this.#t("sending"), stop: this.#t("stop") },
      },
      pause: {
        seconds,
        line: this.#t("pause", { seconds }),
        say: this.#t("soon", { count: seconds }),
      },
      yes: () => void this.#send(going),
      no: () => undefined,
    });
  }

  /** What was prepared comes to the front, and the question waits until the person looked. */
  async #look(going: readonly Prepared[]): Promise<void> {
    const { ctx, add } = this.#deps;
    const { commands } = ctx.runtime;
    for (const { shown, draft, to } of going) {
      const open = shown?.window
        ? commands.run("desk.windows.focus", { window: shown.window })
        : // A message has no window of its own: it opens in Mail as a draft of it.
          commands.run(MAIL_DRAFT, {
            to: to.map((person) => person.email),
            subject: draft?.subject,
            body: draft?.body,
          });
      await Promise.resolve(open).catch(() => {});
    }
    add({
      id: this.#id("looked"),
      kind: "held",
      tier: 2,
      line: this.#t("again"),
      reads: (line) => reads(line, this.#lang()),
      replies: { yes: "", no: this.#t("kept") },
      island: { state: this.#t("over"), yes: this.#yes(going.length), no: this.#t("dont") },
      yes: () => this.#count(going),
      no: () => undefined,
    });
  }

  async #send(going: readonly Prepared[]): Promise<void> {
    const { tell, after } = this.#deps;
    const sent: string[] = [];
    const not: string[] = [];
    let calendar = true;
    // One after another, in the order they were promised: a mail app takes one message at a time.
    for (const item of going) {
      const ok = await this.#mail(item).then(
        () => true,
        () => false,
      );
      (ok ? sent : not).push(this.#noun(item));
      if (!ok) continue;
      if (item.invite) calendar = (await this.#save(item)) && calendar;
      await this.#put(item);
    }
    const lang = this.#lang();
    const lines = [
      sent.length ? this.#t("sent", { things: thingsText(lang, sent) }) : "",
      not.length ? this.#t("notSent", { things: thingsText(lang, not) }) : "",
      calendar ? "" : this.#t("notInCalendar"),
      (sent.length && after?.()) || "",
    ];
    tell(lines.filter(Boolean).join(" "), not.length > 0);
  }

  #noun(item: Prepared): string {
    if (item.invite) return this.#t("inviteName");
    return item.draft?.noun || item.promise.what;
  }

  async #mail(item: Prepared): Promise<void> {
    const { ctx, preparing, theirs, from } = this.#deps;
    const { commands } = ctx.runtime;
    const { draft, invite, path } = item;
    if (path?.endsWith(".csv")) await this.#kept(path, preparing.files);
    const lang = theirs();
    const words = invite && {
      title: invite.title,
      when: whenText(lang, invite.start),
      from: from ?? "",
    };
    await commands.run(MAIL_SEND, {
      to: item.to.flatMap((person) => (person.email ? [person.email] : [])),
      subject: words ? promisedText(lang, "inviteSubject", words) : draft?.subject,
      body: words ? promisedText(lang, "inviteBody", words).trim() : draft?.body,
      ...(path ? { attachments: [path] } : {}),
    });
  }

  /** What the person changed in the sheet and did not save goes too. */
  #kept(path: string, files: DraftFiles): Promise<void> {
    const { commands } = this.#deps.ctx.runtime;
    return keepEdits({ commands, files, wait: () => Promise.resolve() }, path).catch(() => {});
  }

  /** The meeting in the person's own calendar, the one the call was in where there is one. */
  async #save({ invite }: Prepared): Promise<boolean> {
    const { ctx, calendars, preparing } = this.#deps;
    const { commands } = ctx.runtime;
    if (!invite || !commands.has(CALENDAR_SAVE)) return false;
    const calendar = (await preparing.meeting())?.calendar ?? (await usualCalendar(calendars));
    if (!calendar) return false;
    const iso = (ms: number) => new Date(ms).toISOString();
    const change = {
      do: "add",
      title: invite.title,
      start: iso(invite.start),
      end: iso(invite.end),
      ...(invite.place ? { location: invite.place } : {}),
    };
    return Promise.resolve(commands.run(CALENDAR_SAVE, { calendar, changes: [change] })).then(
      () => true,
      () => false,
    );
  }

  /** A window the desk opened for it goes again, unless the person is in it. */
  async #put({ shown }: Prepared): Promise<void> {
    const { ctx } = this.#deps;
    if (!shown?.fresh || !shown.window || ctx.store.get().focused === shown.window) return;
    const { commands } = ctx.runtime;
    await Promise.resolve(commands.run("desk.windows.close", { window: shown.window })).catch(
      () => {},
    );
  }

  /** One question at a time for a call, its own by when it ended: no spaces, as the island sends it. */
  #id(step: string): string {
    return `held:promised-${step}-${this.#deps.ctx.wall()}`;
  }

  #lang(): Language {
    return this.#deps.ctx.store.get().lang;
  }

  #t(key: PromisedCopy, params?: MessageParams): string {
    return promisedText(this.#lang(), key, params);
  }
}
