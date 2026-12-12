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

/** When an event starts, as the schedule's sentences say it. */
export const whenText = (lang: Language, event: EventItem): string =>
  event.allDay
    ? briefingText(lang, "when.allDay")
    : briefingText(lang, "when.at", { time: timeText(lang, Date.parse(event.start)) });

export const eventEntry = (lang: Language, event: EventItem): string =>
  `${event.allDay ? briefingText(lang, "when.allDay") : timeText(lang, Date.parse(event.start))} ${event.title}`;

export const endedEntry = (lang: Language, run: Ended): string =>
  `${run.name} · ${briefingText(lang, run.state === "done" ? "state.done" : "state.failed")}`;

export const runningEntry = (lang: Language, name: string): string =>
  `${name} · ${briefingText(lang, "state.running")}`;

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
