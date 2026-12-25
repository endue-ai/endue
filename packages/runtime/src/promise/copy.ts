/**
 * The promises' words (ADR 0650), from their catalogs (messages/, ADR 0250): what she says when she
 * takes one, when one is due, and how she names a length, a time and a promise in the person's
 * language.
 */
import type { Language, MessageParams } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";
import { HOUR, MINUTE, type Pledge, type PledgeEvent } from "./types";

export type PromiseCopy = KeyOf<keyof typeof catalogs.en, "promise">;

const text = moduleText("promise", catalogs);

export const promiseText = (lang: Language, key: PromiseCopy, params?: MessageParams): string =>
  text(lang, key, params);

/** An event as its messages name it (ids are camelCase). */
const EVENT = {
  "meeting-end": "meetingEnd",
  back: "back",
  "run-end": "runEnd",
  file: "file",
} as const satisfies Record<PledgeEvent, string>;
const eventOf = (p: Pledge) => EVENT[p.on ?? "back"];

/** A length in hours, minutes and (under ten minutes, or when asked) seconds: "1시간 30분". */
export function lengthText(lang: Language, ms: number, seconds = ms < 10 * MINUTE): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const parts: string[] = [];
  if (h) parts.push(text(lang, "unit.hour", { count: h }));
  if (m) parts.push(text(lang, "unit.minute", { count: m }));
  if (s && (seconds || parts.length === 0)) parts.push(text(lang, "unit.second", { count: s }));
  if (parts.length === 0) parts.push(text(lang, "unit.second", { count: 0 }));
  return parts.join(text(lang, "unit.join"));
}

const dayOf = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** A time as she says it: "오후 3:00", "내일 오전 7:30", "12월 16일 오후 3:00". */
export function whenText(lang: Language, at: number, now: number): string {
  const time = new Intl.DateTimeFormat(lang, { hour: "numeric", minute: "2-digit" }).format(at);
  const days = Math.round((dayOf(at) - dayOf(now)) / (24 * HOUR));
  if (days <= 0) return text(lang, "when.today", { time });
  if (days === 1) return text(lang, "when.tomorrow", { time });
  const date = new Intl.DateTimeFormat(lang, { month: "short", day: "numeric" }).format(at);
  return text(lang, "when.date", { date, time });
}

/** How she names a promise: "5분 타이머", "‘빨래 꺼내라고’ 알림", "오후 3:00 알림". */
export function labelOf(p: Pledge, now: number): string {
  const { lang } = p;
  if (p.name) return p.name;
  if (p.kind === "timer")
    return p.about
      ? text(lang, "label.timerAbout", { about: p.about })
      : text(lang, "label.timer", { length: lengthText(lang, p.length ?? 0, false) });
  if (p.about) return text(lang, "label.reminder", { about: p.about });
  if (p.at !== undefined) return text(lang, "label.bare", { when: whenText(lang, p.at, now) });
  return text(lang, `on.${eventOf(p)}`);
}

/** When it is due, as Settings and her list say it. */
export const dueText = (p: Pledge, now: number): string =>
  p.at !== undefined ? whenText(p.lang, p.at, now) : text(p.lang, `on.${eventOf(p)}`);

/** What she says when she takes it. */
export function takenLine(p: Pledge, now: number, relative: boolean): string {
  const { lang } = p;
  if (p.kind === "timer") {
    const length = lengthText(lang, p.length ?? 0, false);
    return p.about
      ? text(lang, "set.timerAbout", { about: p.about, length })
      : text(lang, "set.timer", { length });
  }
  if (p.on && p.at === undefined) return text(lang, `set.${eventOf(p)}`);
  if (relative && p.at !== undefined)
    return text(lang, "set.in", { length: lengthText(lang, p.at - now, false) });
  return text(lang, "set.at", { when: whenText(lang, p.at ?? now, now) });
}

/** What she says when it is due: its own line when one was written, else from what it is about. */
export function dueLine(p: Pledge, now = 0): string {
  const { lang } = p;
  if (p.over && p.at !== undefined && p.at <= now) return p.over;
  if (p.say?.trim()) return p.say.trim();
  if (p.kind === "timer") {
    const length = lengthText(lang, p.length ?? 0, false);
    return p.about
      ? text(lang, "due.timerAbout", { about: p.about, length })
      : text(lang, "due.timer", { length });
  }
  const quoted = /(?:라고|다고)$/u.test(p.about);
  if (p.on) {
    const event = text(lang, `due.${eventOf(p)}`);
    if (!p.about) return event;
    return `${event} ${text(lang, quoted ? "due.eventSaid" : "due.eventAbout", { about: p.about })}`;
  }
  if (!p.about) return text(lang, "due.bare");
  return text(lang, quoted ? "due.said" : "due.about", { about: p.about });
}

/** A few words for the one line after a meeting: what it is about, or its name. */
export const shortOf = (p: Pledge, now: number): string => p.about || labelOf(p, now);
