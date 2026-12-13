/**
 * What becomes an item of Eris's feed (ADR 0625), and in which words: pure functions, so the
 * thresholds are read in one place. Nothing here learns from behaviour: importance comes from the
 * rule that made the item.
 *
 * - A meeting: an event that is not all-day, starting within the lead (10 minutes by default).
 *   Its step opens an https meeting link found in its location or body, else Today.
 * - Mail: unread, and flagged, from an address the person named, or with an urgent word in its
 *   subject. Other unread mail is not told.
 * - The computer: on battery at 20 % or less (10 % urgent); the disk under 10 % or 10 GB free
 *   (5 % or 2 GB urgent).
 * - Notices of Usage, Traffic and Fleet: those apps' own rules decided they are worth telling;
 *   error is urgent, warning high, and every one of Fleet's at least high (it only tells what
 *   needs the person). The step opens the notice's source, never its first action.
 */
import type { EventItem, Language, MessageItem, SystemDisk, SystemPower } from "@endue-ai/bridge";
import type { Notice } from "../notify";
import { feedText } from "./copy";
import type { FeedItem, FeedSource, Importance } from "./types";

/** The apps whose notices the feed takes, and the source each counts as. */
export const NOTICE_SOURCES: Readonly<Record<string, FeedSource>> = {
  "endue.usage": "usage",
  "endue.traffic": "traffic",
  "desk.fleet": "fleet",
};

/** Words that make a subject urgent, in the desk's languages. */
const URGENT =
  /긴급|급함|급해|중요|urgent|asap|important|至急|緊急|重要|紧急|urgente?|dringend|wichtig/iu;

/** Meeting rooms whose links the step opens. */
const ROOMS =
  /https:\/\/[^\s<>"']*(zoom\.us|meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|webex\.com|whereby\.com|meet\.jit\.si)[^\s<>"']*/iu;

const MINUTE = 60_000;

/** The meeting room link an event names, if any. */
export function roomOf(event: Pick<EventItem, "location" | "body">): string | undefined {
  return [event.location, event.body]
    .map((text) => (text ? ROOMS.exec(text)?.[0] : undefined))
    .find((link) => link !== undefined);
}

/** An event that starts within `leadMinutes` of `now`: one line, with its room or Today to open. */
export function meetingItem(
  event: EventItem,
  now: number,
  leadMinutes: number,
  lang: Language,
): FeedItem | undefined {
  if (event.allDay) return undefined;
  const start = Date.parse(event.start);
  if (!Number.isFinite(start) || start < now - MINUTE || start > now + leadMinutes * MINUTE)
    return undefined;
  const minutes = Math.max(0, Math.round((start - now) / MINUTE));
  const title = event.title;
  const room = roomOf(event);
  return {
    key: `calendar:${event.source.connector}/${event.source.instance}/${event.id}@${event.start}`,
    source: "calendar",
    kind: "meeting",
    importance: "high",
    line:
      minutes === 0
        ? feedText(lang, "meeting.now", { title })
        : feedText(lang, "meeting.soon", { title, minutes }),
    aloud:
      minutes === 0
        ? feedText(lang, "meeting.nowAloud")
        : feedText(lang, "meeting.soonAloud", { minutes }),
    step: room
      ? { ask: feedText(lang, "meeting.link"), open: room }
      : { ask: feedText(lang, "meeting.today"), command: "desk.today.open" },
    at: now,
    // Told before it starts; it stops mattering once it is under way.
    until: start + 5 * MINUTE,
  };
}

/** Whether `message` is important by the rules: flagged, from a named address, or urgent words. */
export function important(message: MessageItem, vip: readonly string[]): boolean {
  if (!message.unread) return false;
  if (message.raw?.flagged === true) return true;
  const from = message.from.email?.toLowerCase();
  if (from && vip.some((address) => address.trim().toLowerCase() === from)) return true;
  return URGENT.test(message.title);
}

/** Important unread mail: who it is from and its subject, with the message to open. */
export function mailItem(
  message: MessageItem,
  vip: readonly string[],
  now: number,
  lang: Language,
): FeedItem | undefined {
  if (!important(message, vip)) return undefined;
  const from = message.from.name?.trim() || message.from.email || "?";
  return {
    key: `mail:${message.source.connector}/${message.source.instance}/${message.id}`,
    source: "mail",
    kind: "important",
    importance: "high",
    line: feedText(lang, "mail.important", { from, title: message.title }),
    aloud: feedText(lang, "mail.importantAloud"),
    step: {
      ask: feedText(lang, "mail.open"),
      command: "endue.mail.show",
      args: { source: message.source, id: message.id },
    },
    at: now,
  };
}

/** The key of the battery's item: one, however low it goes. */
export const BATTERY = "system:battery";
/** The key of the disk's item. */
export const DISK = "system:disk";

/** A battery running low: none while it charges or the computer is on mains. */
export function batteryItem(power: SystemPower, now: number, lang: Language): FeedItem | undefined {
  const charge = power.charge;
  if (!power.battery || power.charging === true || charge === undefined || charge > 20)
    return undefined;
  const minutes = power.minutesLeft;
  return {
    key: BATTERY,
    source: "system",
    kind: "battery",
    importance: charge <= 10 ? "urgent" : "high",
    line:
      minutes !== undefined
        ? feedText(lang, "battery.minutes", { charge, minutes })
        : feedText(lang, "battery.low", { charge }),
    at: now,
    until: now + 30 * MINUTE,
  };
}

const GB = 1_000_000_000;

/** Bytes as people read them on a disk: 9.5 GB, 21 GB, 800 MB. */
export function bytesText(bytes: number): string {
  if (bytes < GB) return `${Math.max(0, Math.round(bytes / 1_000_000))} MB`;
  const gb = bytes / GB;
  return `${gb < 10 ? gb.toFixed(1) : Math.round(gb)} GB`;
}

/** A disk filling up: under 10 % or 10 GB free, urgent under 5 % or 2 GB. */
export function diskItem(disk: SystemDisk, now: number, lang: Language): FeedItem | undefined {
  if (disk.total <= 0) return undefined;
  const share = disk.free / disk.total;
  if (share >= 0.1 && disk.free >= 10 * GB) return undefined;
  const urgent = share < 0.05 || disk.free < 2 * GB;
  return {
    key: DISK,
    source: "system",
    kind: "disk",
    importance: urgent ? "urgent" : "high",
    line: feedText(lang, "disk.low", { free: bytesText(disk.free) }),
    at: now,
    until: now + 6 * 60 * MINUTE,
  };
}

/** How much a notice of `source` matters. */
function noticeWeight(source: FeedSource, level: Notice["level"]): Importance {
  if (level === "error") return "urgent";
  if (level === "warning" || source === "fleet") return "high";
  return "normal";
}

/** A notice of Usage, Traffic or Fleet; those of every other caller are left out. */
export function noticeItem(notice: Notice, now: number, lang: Language): FeedItem | undefined {
  const source = NOTICE_SOURCES[notice.caller];
  if (!source) return undefined;
  const title = notice.title.trim();
  if (!title) return undefined;
  const line = /[.!?。！？]$/u.test(title) ? title : `${title}.`;
  const app = feedText(
    lang,
    source === "usage" ? "app.usage" : source === "traffic" ? "app.traffic" : "app.fleet",
  );
  return {
    key: `notice:${notice.caller}:${title}`,
    source,
    kind: "notice",
    importance: noticeWeight(source, notice.level),
    line,
    // A notice may name people: on speakers she says only where it came from.
    aloud: feedText(lang, "app.noticeAloud", { app }),
    step: { ask: feedText(lang, "app.open", { app }), notice: notice.id },
    at: now,
    until: now + 6 * 60 * MINUTE,
  };
}
