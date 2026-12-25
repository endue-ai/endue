/**
 * A meeting the person agreed to in a call, ready to send (ADR 0951): its time in words, and its
 * invitation as an iCalendar file (RFC 5545), which every mail and calendar app opens. The file
 * publishes the event rather than asks for replies: a request names its organizer's address, and
 * the desk does not know the person's.
 */
import type { Language, PersonRef } from "@endue-ai/bridge";

/** How long a meeting is when the call did not say. */
export const USUAL_MINUTES = 30;
const FOLD = 73;

export interface Invite {
  uid: string;
  title: string;
  /** Milliseconds. */
  start: number;
  end: number;
  place?: string;
  to: readonly PersonRef[];
}

/** "12월 29일 (화) 오전 10시": the day and the hour, its minutes only when it has some. */
export function whenText(lang: Language, at: number, zone?: string): string {
  const time = new Intl.DateTimeFormat("en", { minute: "numeric", timeZone: zone }).format(at);
  return new Intl.DateTimeFormat(lang, {
    month: "long",
    day: "numeric",
    weekday: "short",
    hour: "numeric",
    ...(time === "0" ? {} : { minute: "2-digit" }),
    timeZone: zone,
  }).format(at);
}

/** "12월 29일 (화) 10:00": the same for a list, where every minute counts. */
export function shortWhen(lang: Language, at: number, zone?: string): string {
  const day = new Intl.DateTimeFormat(lang, {
    month: "long",
    day: "numeric",
    weekday: "short",
    timeZone: zone,
  }).format(at);
  const clock = new Intl.DateTimeFormat(lang, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: zone,
  }).format(at);
  return `${day} ${clock}`;
}

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/gu, "");
const text = (value: string) =>
  value.replace(/[\\;,]/gu, (c) => `\\${c}`).replace(/\r?\n/gu, "\\n");
/** A parameter's value in quotes, which may hold neither a quote nor a control character. */
const quoted = (value: string) => `"${value.replace(/["\p{Cc}]/gu, "")}"`;

/** `line` in parts of at most 75 bytes, each after the first begun with a space. */
function folded(line: string): string {
  const bytes = new TextEncoder();
  const parts: string[] = [];
  let part = "";
  let size = 0;
  for (const letter of line) {
    const more = bytes.encode(letter).length;
    if (size + more > FOLD) {
      parts.push(part);
      part = "";
      size = 0;
    }
    part += letter;
    size += more;
  }
  return [...parts, part].join("\r\n ");
}

/** The invitation as an .ics file, made at `now`. */
export function icsOf(invite: Invite, now: number): string {
  const people = invite.to.flatMap((person) =>
    person.email
      ? [`ATTENDEE;CN=${quoted(person.name ?? person.email)}:mailto:${person.email}`]
      : [],
  );
  const lines = [
    "BEGIN:VCALENDAR",
    "PRODID:-//endue//Desk//EN",
    "VERSION:2.0",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${invite.uid}`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(invite.start)}`,
    `DTEND:${stamp(invite.end)}`,
    `SUMMARY:${text(invite.title)}`,
    ...(invite.place ? [`LOCATION:${text(invite.place)}`] : []),
    ...people,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(folded).join("\r\n")}\r\n`;
}
