/**
 * How she says times, days and the lines two Erises exchange (ADR 0963). What went over the wire
 * is times alone; the sentences are made here, on each person's own computer, in their language.
 */
import type { FriendMeetWhat, Language } from "@endue-ai/bridge";
import { being, beside, chosen, subject, together, topic } from "../i18n/particles";
import { whenText } from "../promised/invite";
import { friendsText } from "./copy";
import type { Span } from "./windows";

const DAY = 86_400_000;
/** Languages whose clock is said in words ("저녁 7시"), where Intl writes it in digits. */
const IN_WORDS: ReadonlySet<Language> = new Set(["ko"]);
const DOT = " · ";

type Weekday = "short" | "long";
const weekday = (lang: Language, at: number, weekday: Weekday = "short") =>
  new Intl.DateTimeFormat(lang, { weekday }).format(at);

/** The part of the day `hour` is in, as Korean says it before the hour. */
const partOf = (hour: number): string => {
  if (hour < 5) return "새벽";
  if (hour < 12) return "오전";
  if (hour < 18) return "오후";
  return hour < 21 ? "저녁" : "밤";
};

/** "7시", "7시 30분"; with `part` "저녁 7시". Elsewhere the clock's own way: "7 PM", "19 Uhr". */
export function clockText(lang: Language, at: number, part = false): string {
  const date = new Date(at);
  const hour = date.getHours();
  const minute = date.getMinutes();
  if (!IN_WORDS.has(lang)) {
    const minutes = minute ? ({ minute: "2-digit" } as const) : {};
    return new Intl.DateTimeFormat(lang, { hour: "numeric", ...minutes }).format(at);
  }
  const said = `${hour % 12 || 12}시${minute ? ` ${minute}분` : ""}`;
  return part ? `${partOf(hour)} ${said}` : said;
}

const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);
/** Whole days from the day of `from` to the day of `to`. */
const daysTo = (from: number, to: number) => Math.round((midnight(to) - midnight(from)) / DAY);
/** Monday of the week `at` is in. */
const monday = (at: number) => {
  const day = new Date(midnight(at));
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return day.getTime();
};

/** "다음 주", "내일" or the dates themselves: the days from `from` to `to` in a word. */
export function spanText(lang: Language, from: number, to: number, now: number): string {
  const ahead = daysTo(now, from);
  if (daysTo(from, to) === 0) {
    if (ahead === 0) return friendsText(lang, "today");
    if (ahead === 1) return friendsText(lang, "tomorrow");
    const day = { month: "long", day: "numeric", weekday: "short" } as const;
    return new Intl.DateTimeFormat(lang, day).format(from);
  }
  const week = daysTo(monday(now), monday(from)) / 7;
  if (monday(from) === monday(to) && (week === 0 || week === 1))
    return friendsText(lang, week === 0 ? "thisWeek" : "nextWeek");
  return new Intl.DateTimeFormat(lang, { month: "short", day: "numeric" }).formatRange(from, to);
}

const slot = (lang: Language, what: FriendMeetWhat) => friendsText(lang, `slot.${what}`);

/** The days of `spans`, once each: "화 · 수 · 목". Past a week a weekday names two days. */
function dayList(lang: Language, spans: readonly Span[]): string {
  const days = [...new Set(spans.map((s) => midnight(s.start)))].sort((a, b) => a - b);
  const [first, last] = [days[0], days.at(-1)];
  const far = first !== undefined && last !== undefined && daysTo(first, last) > 6;
  const date = new Intl.DateTimeFormat(lang, { month: "numeric", day: "numeric" });
  return days.map((day) => (far ? date.format(day) : weekday(lang, day))).join(DOT);
}

/** What the asking Eris told: "다음 주 저녁은 화 · 수 · 목이 비어요". */
export function freeLine(
  lang: Language,
  what: FriendMeetWhat,
  free: readonly Span[],
  asked: { from: number; to: number },
  now: number,
): string {
  const one = daysTo(asked.from, asked.to) === 0;
  return friendsText(lang, one ? "line.freeOne" : "line.free", {
    when: spanText(lang, asked.from, asked.to, now),
    slot: topic(lang, slot(lang, what)),
    days: subject(lang, dayList(lang, free)),
  });
}

/** What the friend's Eris answered: "화는 안 되고, 수 · 목 7시가 좋아요". */
export function timesLine(
  lang: Language,
  offered: readonly Span[],
  times: readonly Span[],
): string {
  if (times.length === 0) return friendsText(lang, "line.none");
  const at = new Map<string, Span[]>();
  for (const time of [...times].sort((a, b) => a.start - b.start)) {
    const clock = clockText(lang, time.start);
    at.set(clock, [...(at.get(clock) ?? []), time]);
  }
  const said = [...at].map(([clock, spans]) => `${dayList(lang, spans)} ${clock}`).join(", ");
  const can = new Set(times.map((s) => midnight(s.start)));
  const not = offered.filter((s) => !can.has(midnight(s.start)));
  const params = { times: subject(lang, said) };
  if (not.length === 0) return friendsText(lang, "line.times", params);
  return friendsText(lang, "line.timesNot", { ...params, no: topic(lang, dayList(lang, not)) });
}

const placed = (time: string, place: string | undefined) => (place ? `${time}, ${place}` : time);

/** "그럼 수요일 7시, 성수로 할게요". */
export function settleLine(lang: Language, time: Span, place?: string): string {
  const day = weekday(lang, time.start, "long");
  const said = placed(`${day} ${clockText(lang, time.start)}`, place);
  return friendsText(lang, "line.settle", { time: chosen(lang, said) });
}

/** The whole time and place, as both people are asked: "12월 30일 (수) 저녁 7시, 성수". */
export function fullTime(lang: Language, time: Span, place?: string, part = true): string {
  if (!IN_WORDS.has(lang)) return placed(whenText(lang, time.start), place);
  const day = new Intl.DateTimeFormat(lang, { month: "long", day: "numeric", weekday: "short" });
  return placed(`${day.format(time.start)} ${clockText(lang, time.start, part)}`, place);
}

/** The same once it is made: "수요일 저녁 7시, 성수"; within a week the weekday says the day. */
export function shortTime(lang: Language, time: Span, now: number, place?: string): string {
  if (daysTo(now, time.start) > 6) return fullTime(lang, time, place);
  const day = weekday(lang, time.start, "long");
  return placed(`${day} ${clockText(lang, time.start, true)}`, place);
}

/** "지민 님과 약속을 잡았어요. 수요일 저녁 7시, 성수예요." */
export const doneLine = (
  lang: Language,
  name: string,
  time: Span,
  now: number,
  place?: string,
): string =>
  friendsText(lang, "done", { name, time: being(lang, shortTime(lang, time, now, place)) });

/** The event's title in the person's own calendar: "지민과 저녁". */
export const titleOf = (lang: Language, name: string, what: FriendMeetWhat): string =>
  friendsText(lang, "title", {
    with: together(lang, name),
    what: friendsText(lang, `what.${what}`),
  });

/** "지민 님과 이어졌어요. 이제 “지민이랑 저녁 약속 잡아 줘”라고 말해 보세요." */
export const knownLine = (lang: Language, name: string): string =>
  friendsText(lang, "known", { name, with: beside(lang, name) });
