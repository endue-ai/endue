/**
 * What Eris says and shows in her briefing (ADR 0626), from what was gathered on the computer:
 * one sentence per part, at most six in all (about 30 seconds of speech), and a card with a row per
 * part naming up to three entries. The morning one opens with the profile's greeting (or a line of
 * its own), then the weather, the day's schedule, the runs that ended overnight, important mail
 * and what waits. The evening one says what ended today, what was held and how tomorrow starts,
 * what is left, what runs tonight and tomorrow's weather. A part with nothing to say keeps quiet
 * in speech and says so on the card; a day with nothing at all is one short line. On speakers
 * (ADR 0629) she says the quiet speech: counts and times, never an event's title or a sender, which
 * stay on the card. Pure.
 */
import type { EventItem, Language } from "@endue-ai/bridge";
import { waitingText } from "../eris/waiting";
import { briefingText } from "./copy";
import type { Briefing, Facts, Part, Row, Weather } from "./types";
import { nowLine, tomorrowLine } from "./weather-said";
import { midnight } from "./when";
import {
  byStart,
  dateText,
  ENTRIES,
  endedEntry,
  eventEntry,
  folded,
  mailEntry,
  runningEntry,
  senderOf,
  someText,
  timeText,
  upcomingEntry,
  whenText,
} from "./words";

/** A part's sentence (absent when it keeps quiet), its card line and entries. */
interface Said {
  part: Part;
  label: Row["label"];
  sentence?: string;
  /** The sentence with no title or sender in it, for the speakers (ADR 0629). */
  aloud?: string;
  line: string;
  entries: string[];
}

const weatherPart = (lang: Language, weather: Weather, tomorrow: boolean): Said => {
  const label = briefingText(lang, "label.weather");
  if (weather === "unset") {
    return { part: "weather", label, line: briefingText(lang, "weather.unset"), entries: [] };
  }
  const sentence =
    weather === "offline"
      ? briefingText(lang, "weather.offline")
      : tomorrow || weather.now === undefined
        ? tomorrowLine(lang, weather)
        : nowLine(lang, weather);
  return { part: "weather", label, sentence, line: sentence, entries: [] };
};

const endedPart = (facts: Facts): Said => {
  const { lang } = facts;
  const night = facts.kind === "morning";
  const label = briefingText(lang, night ? "label.overnight" : "label.today");
  const entries = folded(facts.ended, (run) => JSON.stringify([run.state, run.name]))
    .slice(0, ENTRIES)
    .map(({ item, count }) => endedEntry(lang, item, count));
  const done = facts.ended.filter((run) => run.state === "done").length;
  const failed = facts.ended.length - done;
  if (facts.ended.length === 0)
    return { part: "overnight", label, line: briefingText(lang, "ended.none"), entries };
  const span = briefingText(lang, night ? "span.night" : "span.day");
  const runs = (count: number) => briefingText(lang, "runs.count", { count });
  const all = facts.ended.length;
  const sentence = facts.endedMore
    ? briefingText(lang, "ended.many", { span, count: all })
    : done > 0 && failed > 0
      ? briefingText(lang, "ended.both", { span, done: runs(done), failed, count: done })
      : done > 0
        ? briefingText(lang, "ended.done", { span, done: runs(done), count: done })
        : briefingText(lang, "ended.failed", { span, failed: runs(failed), count: failed });
  return { part: "overnight", label, sentence, line: sentence, entries };
};

const mailPart = (facts: Facts, speak: boolean): Said => {
  const { lang, mail } = facts;
  const label = briefingText(lang, "label.mail");
  const entries = mail.slice(0, ENTRIES).map(mailEntry);
  const first = mail[0];
  if (!first) return { part: "mail", label, line: briefingText(lang, "mail.none"), entries };
  const sentence =
    mail.length === 1
      ? briefingText(lang, "mail.one", { from: senderOf(first), title: first.title })
      : briefingText(lang, "mail.many", { count: mail.length, from: senderOf(first) });
  const aloud = briefingText(lang, "mail.quiet", {
    mail: briefingText(lang, "mails.count", { count: mail.length }),
  });
  return { part: "mail", label, ...(speak ? { sentence, aloud } : {}), line: sentence, entries };
};

const waitingPart = (facts: Facts, speak: boolean): Said => {
  const { lang, waiting } = facts;
  const label = briefingText(lang, "label.waiting");
  const entries = waiting.slice(0, ENTRIES).map((w) => waitingText(lang, w));
  const first = waiting[0];
  if (!first) return { part: "waiting", label, line: briefingText(lang, "waiting.none"), entries };
  const sentence =
    waiting.length === 1
      ? briefingText(lang, "waiting.one", { item: waitingText(lang, first) })
      : briefingText(lang, "waiting.many", {
          waiting: briefingText(lang, "things.count", { count: waiting.length }),
        });
  return { part: "waiting", label, ...(speak ? { sentence } : {}), line: sentence, entries };
};

/** The evening's "what is left": what waits and unread important mail, in one sentence. */
const leftSentence = (facts: Facts, on: (part: Part) => boolean): string | undefined => {
  const { lang } = facts;
  const w = on("waiting") ? facts.waiting.length : 0;
  const m = on("mail") ? facts.mail.length : 0;
  const waiting = briefingText(lang, "things.count", { count: w });
  const mail = briefingText(lang, "mails.count", { count: m });
  if (w > 0 && m > 0) return briefingText(lang, "left.both", { waiting, mail });
  if (w > 0) return briefingText(lang, "left.waiting", { waiting });
  if (m > 0) return briefingText(lang, "left.mail", { mail });
  return undefined;
};

const schedulePart = (facts: Facts): Said => {
  const { lang, now } = facts;
  const label = briefingText(lang, "label.schedule");
  const events = [...facts.events].sort(byStart);
  const tomorrow = midnight(now, 1);
  if (facts.kind === "morning") {
    const today = events.filter((e) => Date.parse(e.start) < tomorrow);
    const entries = today.slice(0, ENTRIES).map((e) => eventEntry(lang, e));
    const first = today.find((e) => !e.allDay) ?? today[0];
    if (!first)
      return { part: "schedule", label, line: briefingText(lang, "schedule.none"), entries };
    const counted = briefingText(lang, "events.count", { count: today.length });
    const when = whenText(lang, first);
    const sentence = briefingText(lang, "schedule.some", {
      events: counted,
      title: first.title,
      when,
      count: today.length,
    });
    const aloud = briefingText(lang, "schedule.someQuiet", {
      events: counted,
      when,
      count: today.length,
    });
    return { part: "schedule", label, sentence, aloud, line: sentence, entries };
  }
  const held = events.filter(
    (e) => Date.parse(e.start) < now && Date.parse(e.start) >= midnight(now),
  );
  const next = events.filter(
    (e) => Date.parse(e.start) >= tomorrow && Date.parse(e.start) < midnight(now, 2),
  );
  const first: EventItem | undefined = next.find((e) => !e.allDay) ?? next[0];
  const entries = next.slice(0, ENTRIES).map((e) => eventEntry(lang, e));
  const count = held.length;
  const heldText = briefingText(lang, "events.count", { count });
  const when = first ? whenText(lang, first) : "";
  const [sentence, aloud] =
    count > 0 && first
      ? [
          briefingText(lang, "schedule.both", {
            events: heldText,
            title: first.title,
            when,
            count,
          }),
          briefingText(lang, "schedule.bothQuiet", { events: heldText, when, count }),
        ]
      : count > 0
        ? [briefingText(lang, "schedule.held", { events: heldText, count })]
        : first
          ? [
              briefingText(lang, "schedule.tomorrow", { title: first.title, when }),
              briefingText(lang, "schedule.tomorrowQuiet", { when }),
            ]
          : [briefingText(lang, "schedule.free")];
  return {
    part: "schedule",
    label,
    sentence,
    ...(aloud ? { aloud } : {}),
    line: sentence,
    entries,
  };
};

const tonightPart = (facts: Facts): Said => {
  const { lang } = facts;
  const label = briefingText(lang, "label.tonight");
  const entries = [
    ...facts.tonight.map((r) => upcomingEntry(lang, r)),
    ...folded(facts.running, (name) => name).map(({ item, count }) =>
      runningEntry(lang, item, count),
    ),
  ].slice(0, ENTRIES);
  // Two named at most, and how many more: a name that runs twice is named once.
  const routines = facts.tonight.map((r) => `‘${r.name}’ (${timeText(lang, r.at)})`);
  const r = routines.length > 0 ? someText(lang, routines, 2) : "";
  const g =
    facts.running.length > 0
      ? someText(
          lang,
          facts.running.map((n) => `‘${n}’`),
          2,
        )
      : "";
  const sentence =
    r && g
      ? briefingText(lang, "tonight.both", { routines: r, running: g })
      : r
        ? briefingText(lang, "tonight.routines", { routines: r })
        : g
          ? briefingText(lang, "tonight.running", { running: g })
          : undefined;
  const line = sentence ?? briefingText(lang, "tonight.none");
  return { part: "tonight", label, ...(sentence ? { sentence } : {}), line, entries };
};

/**
 * Whether there is nothing to tell: no forecast, no event, no mail, no run that ended, nothing that
 * waits, runs or is due tonight. Such a briefing is made when it is asked for, and never given by
 * itself (ADR 0998): "nothing ended, nothing waits" told unasked, as on the day a desk is new, is
 * noise. A greeting alone does not make one.
 */
export function tellsNothing(facts: Facts, on: (part: Part) => boolean): boolean {
  const told =
    (on("weather") && typeof facts.weather === "object") ||
    (on("schedule") && facts.events.length > 0) ||
    (on("mail") && facts.mail.length > 0) ||
    (on("overnight") && facts.ended.length > 0) ||
    (on("waiting") && facts.waiting.length > 0) ||
    (on("tonight") && facts.tonight.length + facts.running.length > 0);
  return !told;
}

/** The briefing of `facts`, with the parts `on` lets through. */
export function assemble(facts: Facts, on: (part: Part) => boolean): Briefing {
  const { lang, kind } = facts;
  const morning = kind === "morning";
  const parts: Said[] = [];
  const weather =
    on("weather") && facts.weather ? weatherPart(lang, facts.weather, !morning) : undefined;
  if (morning) {
    if (weather) parts.push(weather);
    if (on("schedule")) parts.push(schedulePart(facts));
    if (on("overnight")) parts.push(endedPart(facts));
    if (on("mail")) parts.push(mailPart(facts, true));
    if (on("waiting")) parts.push(waitingPart(facts, true));
  } else {
    if (on("overnight")) parts.push(endedPart(facts));
    if (on("schedule")) parts.push(schedulePart(facts));
    if (on("waiting")) parts.push(waitingPart(facts, false));
    if (on("mail")) parts.push(mailPart(facts, false));
    if (on("tonight")) parts.push(tonightPart(facts));
    if (weather) parts.push(weather);
  }
  const open =
    facts.greeting.trim() || briefingText(lang, morning ? "open.morning" : "open.evening");
  const sentences = [open, ...said(facts, parts, on, false)].slice(0, 6);
  const quiet = [open, ...said(facts, parts, on, true)].slice(0, 6);
  return {
    kind,
    title: briefingText(lang, morning ? "title.morning" : "title.evening", {
      date: dateText(lang, facts.now),
    }),
    sentences,
    speech: sentences.join(" "),
    quiet: quiet.join(" "),
    rows: parts.map(({ part, label, line, entries }) => ({ part, label, line, entries })),
  };
}

/**
 * The sentences after the opening: a quiet day is one line; the evening's left is one. `quiet`
 * takes each part's sentence with no title or sender in it, where it has one.
 */
function said(facts: Facts, parts: Said[], on: (part: Part) => boolean, quiet: boolean): string[] {
  const morning = facts.kind === "morning";
  const busy =
    (on("overnight") && facts.ended.length > 0) ||
    (on("mail") && facts.mail.length > 0) ||
    (on("waiting") && facts.waiting.length > 0) ||
    (morning
      ? facts.events.length > 0
      : facts.events.some((e) => Date.parse(e.start) >= midnight(facts.now)) ||
        facts.tonight.length > 0 ||
        facts.running.length > 0);
  const out: string[] = [];
  let left = false;
  for (const part of parts) {
    if (part.part === "schedule" && !busy) {
      out.push(briefingText(facts.lang, morning ? "clear.morning" : "clear.evening"));
      continue;
    }
    if ((part.part === "waiting" || part.part === "mail") && !morning) {
      const sentence = left ? undefined : leftSentence(facts, on);
      left = true;
      if (sentence) out.push(sentence);
      continue;
    }
    const sentence = quiet ? (part.aloud ?? part.sentence) : part.sentence;
    if (sentence) out.push(sentence);
  }
  return out;
}
