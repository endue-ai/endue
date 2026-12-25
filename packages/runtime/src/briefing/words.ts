/**
 * The briefing's small words (ADR 0626): times, dates, lists and the entries of the card, in the
 * person's language. Pure.
 */
import type { EventItem, Language, MessageItem } from "@endue-ai/bridge";
import { briefingText } from "./copy";
import type { Ended, Upcoming } from "./types";

/** A card's entries per part, at most. */
export const ENTRIES = 3;

export const timeText = (lang: Language, ms: number): string =>
  new Intl.DateTimeFormat(lang, { hour: "numeric", minute: "2-digit" }).format(ms);

export const dateText = (lang: Language, ms: number): string =>
  new Intl.DateTimeFormat(lang, { weekday: "short", month: "short", day: "numeric" }).format(ms);

/** Names as one phrase: "A and B", "A, B and C". */
export const listText = (lang: Language, names: readonly string[]): string =>
  new Intl.ListFormat(lang, { type: "conjunction" }).format(names);

/**
 * The first of `names` as one phrase, and how many the rest are: "A and B", "A, B and 3 more". A
 * name said twice is said once; `count` is how many things the names stand for in all.
 */
export function someText(lang: Language, names: readonly string[], most: number): string {
  const shown = folded(names, (name) => name).slice(0, most);
  const left = names.length - shown.reduce((n, { count }) => n + count, 0);
  const said = shown.map(({ item }) => item);
  if (left <= 0) return listText(lang, said);
  return briefingText(lang, "list.others", { list: said.join(separatorOf(lang)), count: left });
}

/** What the language puts between the first items of a list: ", " or "、". */
export function separatorOf(lang: Language): string {
  const [a, b, c] = ["\u0001", "\u0002", "\u0003"];
  const list = new Intl.ListFormat(lang, { type: "conjunction" }).format([a, b, c]);
  return list.slice(list.indexOf(a) + 1, list.indexOf(b));
}

/** `items` in order with each repeat folded into its first, and how many each stands for. */
export function folded<T>(
  items: readonly T[],
  key: (item: T) => string,
): { item: T; count: number }[] {
  const out: { item: T; count: number }[] = [];
  const at = new Map<string, { item: T; count: number }>();
  for (const item of items) {
    const k = key(item);
    const seen = at.get(k);
    if (seen) seen.count += 1;
    else {
      const entry = { item, count: 1 };
      at.set(k, entry);
      out.push(entry);
    }
  }
  return out;
}

/** A name, with how many it stands for when more than one: "Codex · api ×2". */
const times = (name: string, count: number) => (count > 1 ? `${name} ×${count}` : name);

/** When an event starts, as the schedule's sentences say it. */
export const whenText = (lang: Language, event: EventItem): string =>
  event.allDay
    ? briefingText(lang, "when.allDay")
    : briefingText(lang, "when.at", { time: timeText(lang, Date.parse(event.start)) });

export const eventEntry = (lang: Language, event: EventItem): string =>
  `${event.allDay ? briefingText(lang, "when.allDay") : timeText(lang, Date.parse(event.start))} ${event.title}`;

export const endedEntry = (lang: Language, run: Ended, count = 1): string =>
  `${times(run.name, count)} · ${briefingText(lang, run.state === "done" ? "state.done" : "state.failed")}`;

export const runningEntry = (lang: Language, name: string, count = 1): string =>
  `${times(name, count)} · ${briefingText(lang, "state.running")}`;

export const upcomingEntry = (lang: Language, routine: Upcoming): string =>
  `${timeText(lang, routine.at)} ${routine.name}`;

export const senderOf = (message: MessageItem): string =>
  message.from.name?.trim() || message.from.email || "?";

export const mailEntry = (message: MessageItem): string =>
  `${senderOf(message)} · ${message.title}`;

/** Events in the order they start, all-day ones first within a day. */
export const byStart = (a: EventItem, b: EventItem): number =>
  Date.parse(a.start) - Date.parse(b.start) ||
  Number(b.allDay === true) - Number(a.allDay === true);
