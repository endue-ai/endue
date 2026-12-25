/**
 * When a line says a promise is due (ADR 0650), read here without a model, in Korean and English:
 * a length from now ("10분 뒤", "1시간 반 후", "in 10 minutes"), a clock time ("3시에", "오후 3시 반",
 * "at 3pm", "tomorrow at 9") or a part of the day by the briefing's times ("내일 아침", "this
 * evening"). A clock hour without am or pm is the next one between 07:00 and 22:59. Other languages
 * and harder lines go to the brain, which gives a time itself.
 */
import { HOUR, MINUTE } from "./types";

/** The briefing's morning and evening times, HH:MM. */
export interface DayTimes {
  morning: string;
  evening: string;
}

export interface When {
  /** When it is due (ms since the epoch). */
  at: number;
  /** The words that said it, to take out of what the promise is about. */
  span: string;
  /** Said as a length from now, not a clock time. */
  relative: boolean;
}

const NATIVE: Record<string, number> = {
  열다섯: 15,
  열한: 11,
  열두: 12,
  열세: 13,
  열네: 14,
  다섯: 5,
  여섯: 6,
  일곱: 7,
  여덟: 8,
  아홉: 9,
  스무: 20,
  스물: 20,
  서른: 30,
  마흔: 40,
  쉰: 50,
  열: 10,
  한: 1,
  두: 2,
  세: 3,
  네: 4,
};
const SINO = "일이삼사오육칠팔구";
const ENGLISH: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  "forty-five": 45,
  fifty: 50,
  sixty: 60,
  ninety: 90,
};

/** A Korean number, said in digits, native words or Sino-Korean ones. */
const KO_N = `(\\d+|(?<![가-힣])(?:${Object.keys(NATIVE).join("|")}|[${SINO}]?십[${SINO}]?|[${SINO}]))`;
const EN_N = `(\\d+|${Object.keys(ENGLISH)
  .sort((a, b) => b.length - a.length)
  .join("|")})`;

/** The number a word says, or NaN. */
export function numberOf(word: string): number {
  if (/^\d+$/u.test(word)) return Number(word);
  const known = NATIVE[word] ?? ENGLISH[word.toLowerCase()];
  if (known !== undefined) return known;
  const sino = /^([일이삼사오육칠팔구])?(십)?([일이삼사오육칠팔구])?$/u.exec(word);
  if (!sino || (!sino[2] && !sino[1])) return Number.NaN;
  const digit = (c?: string) => (c ? SINO.indexOf(c) + 1 : 0);
  return sino[2] ? (digit(sino[1]) || 1) * 10 + digit(sino[3]) : digit(sino[1]);
}

/** A length said in Korean: "1시간 30분", "1시간 반", "30초", "오 분". */
const KO_LENGTH = new RegExp(
  `(?:${KO_N}\\s*시간\\s*(반)?)?\\s*(?:${KO_N}\\s*분\\s*(반)?)?\\s*(?:${KO_N}\\s*초)?`,
  "u",
);
/** A length said in English: "an hour and a half", "90 minutes", "half an hour". */
const EN_LENGTH = new RegExp(
  `(half an? hour|${EN_N}\\s+(hours?|hrs?|minutes?|mins?|seconds?|secs?)(?:\\s+and\\s+(a half|${EN_N}\\s+(?:minutes?|mins?)))?)`,
  "iu",
);

const lengthKo = (m: RegExpExecArray): number => {
  const [, h, halfH, min, halfM, s] = m;
  let ms = 0;
  if (h) ms += numberOf(h) * HOUR + (halfH ? 30 * MINUTE : 0);
  if (min) ms += numberOf(min) * MINUTE + (halfM ? 30_000 : 0);
  if (s) ms += numberOf(s) * 1000;
  return ms;
};

const lengthEn = (m: RegExpExecArray): number => {
  const [, whole, n, unit, plus, plusN] = m;
  if (whole?.toLowerCase().startsWith("half")) return 30 * MINUTE;
  const u = (unit ?? "").toLowerCase();
  const per = u.startsWith("h") ? HOUR : u.startsWith("m") ? MINUTE : 1000;
  let ms = numberOf(n ?? "") * per;
  if (plus?.toLowerCase() === "a half") ms += per / 2;
  else if (plusN) ms += numberOf(plusN) * MINUTE;
  return ms;
};

/** A length the line says on its own ("5분", "5 minutes"), with its words; for timers and "미뤄". */
export function lengthOf(text: string): { ms: number; span: string } | undefined {
  const en = EN_LENGTH.exec(text);
  if (en && lengthEn(en) > 0) return { ms: lengthEn(en), span: en[0] };
  const ko = new RegExp(KO_LENGTH.source, "gu");
  for (const m of text.matchAll(ko)) {
    if (!m[0].trim()) continue;
    const ms = lengthKo(m as RegExpExecArray);
    if (ms > 0) return { ms, span: m[0].trim() };
  }
  return undefined;
}

const KO_AFTER = /^\s*(?:뒤|후|있다가|지나서|이따가?)(?:에)?/u;
const EN_IN = /\b(?:in|after)\s+$/iu;
const EN_FROM_NOW = /^\s*from now/iu;

function relativeOf(text: string, now: number): When | undefined {
  const ko = new RegExp(KO_LENGTH.source, "gu");
  for (const m of text.matchAll(ko)) {
    if (!m[0].trim()) continue;
    const after = KO_AFTER.exec(text.slice((m.index ?? 0) + m[0].length));
    const ms = lengthKo(m as RegExpExecArray);
    if (after && ms > 0) return { at: now + ms, span: `${m[0]}${after[0]}`.trim(), relative: true };
  }
  const en = new RegExp(EN_LENGTH.source, "giu");
  for (const m of text.matchAll(en)) {
    const before = EN_IN.exec(text.slice(0, m.index));
    const after = EN_FROM_NOW.exec(text.slice((m.index ?? 0) + m[0].length));
    const ms = lengthEn(m as RegExpExecArray);
    if ((before || after) && ms > 0)
      return {
        at: now + ms,
        span: `${before?.[0] ?? ""}${m[0]}${after?.[0] ?? ""}`,
        relative: true,
      };
  }
  return undefined;
}

/** HH:MM as [hours, minutes]. */
const hhmm = (text: string, fallback: [number, number]): [number, number] => {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/u.exec(text);
  return m ? [Number(m[1]), Number(m[2])] : fallback;
};

/** Ms of day `days` after now's, at h:m local time. */
const dayAt = (now: number, days: number, h: number, m: number): number => {
  const d = new Date(now);
  d.setDate(d.getDate() + days);
  d.setHours(h, m, 0, 0);
  return d.getTime();
};

type Half = "am" | "pm" | undefined;

/** The hour on the clock: am or pm said, else the next one between 07:00 and 22:59. */
function clockAt(now: number, day: number | undefined, h: number, m: number, half: Half): number {
  if (h >= 13 || h === 0 || half) {
    const hour = half === "pm" && h < 12 ? h + 12 : half === "am" && h === 12 ? 0 : h;
    const at = dayAt(now, day ?? 0, hour % 24, m) + (hour >= 24 ? 24 * HOUR : 0);
    return day === undefined && at <= now ? dayAt(now, 1, hour % 24, m) : at;
  }
  const hours = [h, h + 12].filter((x) => x >= 7 && x <= 22);
  if (day !== undefined) return dayAt(now, day, hours[0] ?? h, m);
  for (const d of [0, 1])
    for (const hour of hours) {
      const at = dayAt(now, d, hour, m);
      if (at > now) return at;
    }
  return dayAt(now, 1, h, m);
}

const KO_DAY: Record<string, number> = { 오늘: 0, 내일: 1, 모레: 2 };
const KO_HALF: Record<string, Half> = {
  오전: "am",
  아침: "am",
  새벽: "am",
  오후: "pm",
  낮: "pm",
  저녁: "pm",
  밤: "pm",
};
const KO_CLOCK = new RegExp(
  `(?:(오늘|내일|모레)\\s*)?(?:(오전|오후|아침|낮|저녁|밤|새벽)\\s*)?${KO_N}\\s*시(?!간)(?:\\s*(?:${KO_N}\\s*분|(반)))?(?:\\s*에)?`,
  "u",
);
const KO_PART = /(?:(오늘|내일|모레)\s*)?(아침|저녁|밤|점심)(?:\s*에|때)?/u;
const EN_CLOCK =
  /\b(?:(today|tomorrow|tonight)\s+)?(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?:\s+(today|tomorrow))?|\b(?:(today|tomorrow)\s+)?at\s+(\d{1,2})(?::(\d{2}))?(?:\s+(today|tomorrow))?\b/iu;
const EN_PART = /\b(?:(this|tomorrow)\s+)?(morning|evening|afternoon|tonight)\b|\bat noon\b/iu;
const DIGITAL = /(?:(오늘|내일|모레|today|tomorrow)\s*)?\b([01]?\d|2[0-3]):([0-5]\d)\b/iu;

/** "내일 오후 3시 반", "밤 12시": the Korean hour, with its day and half if said. */
function koClock(text: string, now: number): When | undefined {
  const ko = KO_CLOCK.exec(text);
  if (!ko) return undefined;
  const [span, day, part, h, min, half] = ko;
  const m = half ? 30 : min ? numberOf(min) : 0;
  let hour = numberOf(h ?? "");
  if (part === "밤" && hour === 12) hour = 24;
  if (!Number.isFinite(hour) || hour > 24 || m >= 60) return undefined;
  const days = day === undefined ? undefined : KO_DAY[day];
  return {
    at: clockAt(now, days, hour, m, part ? KO_HALF[part] : undefined),
    span,
    relative: false,
  };
}

/** "tomorrow at 3pm", "at 9:30 tonight": the English hour. */
function enClock(text: string, now: number): When | undefined {
  const en = EN_CLOCK.exec(text);
  if (!en) return undefined;
  const day = (en[1] ?? en[5] ?? en[6] ?? en[9])?.toLowerCase();
  const h = Number(en[2] ?? en[7]);
  const m = Number(en[3] ?? en[8] ?? 0);
  if (h > 23 || m >= 60) return undefined;
  const ampm = en[4]?.toLowerCase().startsWith("p") ? "pm" : en[4] ? "am" : undefined;
  const half: Half = day === "tonight" && !ampm ? "pm" : ampm;
  const days = day === "tomorrow" ? 1 : day === "today" || day === "tonight" ? 0 : undefined;
  return { at: clockAt(now, days, h, m, half), span: en[0], relative: false };
}

/** "14:30", "내일 09:00": a 24-hour clock. */
function digitalClock(text: string, now: number): When | undefined {
  const digital = DIGITAL.exec(text);
  if (!digital) return undefined;
  const day = digital[1]?.toLowerCase();
  const days = day === "내일" || day === "tomorrow" ? 1 : day === "모레" ? 2 : day ? 0 : undefined;
  const at = clockAt(now, days, Number(digital[2]), Number(digital[3]), "am");
  return { at, span: digital[0], relative: false };
}

/** The hour a part of the day names: morning and evening as the person set them. */
function partHour(word: string, times: DayTimes): [number, number] {
  const evening = hhmm(times.evening, [18, 0]);
  if (word === "아침" || word === "morning") return hhmm(times.morning, [7, 0]);
  if (word === "점심" || word.includes("noon")) return [12, 0];
  if (word === "afternoon") return [14, 0];
  if (word === "밤" || word === "tonight") return [Math.max(evening[0], 21), 0];
  return evening;
}

/** "내일 아침", "this evening": a part of the day, the next one when no day is said. */
function partOfDay(text: string, now: number, times: DayTimes): When | undefined {
  const part = KO_PART.exec(text) ?? EN_PART.exec(text);
  if (!part) return undefined;
  const [span, day, name] = part;
  const [h, m] = partHour((name ?? span).toLowerCase(), times);
  const said = day ? (KO_DAY[day] ?? (day.toLowerCase() === "tomorrow" ? 1 : 0)) : undefined;
  let at = dayAt(now, said ?? 0, h, m);
  if (said === undefined && at <= now) at = dayAt(now, 1, h, m);
  return { at, span, relative: false };
}

function clockOf(text: string, now: number, times: DayTimes): When | undefined {
  return (
    koClock(text, now) ??
    enClock(text, now) ??
    digitalClock(text, now) ??
    partOfDay(text, now, times)
  );
}

/** When `text` says something is due, or undefined when it says no time. */
export function whenOf(text: string, now: number, times: DayTimes): When | undefined {
  return relativeOf(text, now) ?? clockOf(text, now, times);
}
