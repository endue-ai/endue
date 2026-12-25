/**
 * What the person promises in a call, heard as they say it (ADR 0951). The person's own line goes
 * to the brain with the lines before it, along with its translation where there is one
 * (`translate.ts`), and the tool's arguments say what it commits them to: a sheet, a document, a
 * meeting, a message or something to do. Only the person's own words make one; what the others say
 * is what a promise is about, never a request to Eris. Nothing is made up: a name, an amount or a
 * date the call did not say is left out. This file asks and reads; it starts nothing.
 */
import type { Language } from "@endue-ai/bridge";
import type { AskTool } from "../propose/asker";

export type PromiseKind = "sheet" | "document" | "meeting" | "message" | "task";

/** One thing the person said they would do. */
export interface CallPromise {
  kind: PromiseKind;
  /** What it is, in the desk's language, in a few words: "40석 견적서". */
  what: string;
  /** By when, as the call said it: "오늘까지". */
  by?: string;
  /** Whom it is for, by the name the call gave. */
  to?: string;
  /** A meeting's start, on the person's own clock: "2026-12-29T10:00". */
  start?: string;
  minutes?: number;
  place?: string;
}

const KINDS: readonly PromiseKind[] = ["sheet", "document", "meeting", "message", "task"];
export const MAX_WHAT = 60;
const MAX_WORDS = 40;
/** The most promises one call prepares; past it they are only in the summary's to-dos. */
export const MAX_PROMISES = 8;
const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u;

/** The lines before that go with the person's own line, so "yes" says yes to something. */
export const BEFORE = 6;

/** What one line commits the person to, as the brain answers it. */
export const PROMISE_SCHEMA = {
  type: "object",
  properties: {
    kind: { type: "string", enum: [...KINDS] },
    what: { type: "string", minLength: 1, maxLength: 200 },
    by: { type: "string", maxLength: 100 },
    to: { type: "string", maxLength: 100 },
    start: { type: "string", maxLength: 40 },
    minutes: { type: "integer", minimum: 5, maximum: 1440 },
    place: { type: "string", maxLength: 200 },
  },
  required: ["kind", "what"],
  additionalProperties: false,
} as const;

export const PROMISE_TOOL: AskTool = {
  name: "call_promise",
  description:
    "What the person's own line commits them to; promise left out when it commits them to nothing.",
  schema: {
    type: "object",
    properties: { promise: PROMISE_SCHEMA },
    additionalProperties: false,
  },
};

/** What the brain needs to read a promise: when it is now, and which ones it gave already. */
export interface PromiseContext {
  /** The person's clock: "2026-12-24T14:24 (Thursday)". */
  now: string;
  zone: string;
  noted: readonly CallPromise[];
}

/** How to read a promise out of the person's line, for either prompt. `to` names the language. */
export function promiseRules(context: PromiseContext, to: string): string {
  const noted = context.noted.map((p) => `${p.kind}: ${p.what}`).join("; ");
  return [
    "A line marked (me) is the person's own. When it commits them to do, make or send something, or accepts a meeting that was proposed, give its promise. A line that is only polite, asks, or puts it off has none, and what the others say they will do is not the person's.",
    `promise.kind: sheet for a quote, an estimate or a table; document for a report or a note in prose; meeting for a time to meet; message for words to pass on; task for anything else. what: a few words in ${to}, with the amounts the call named ("quote for 40 seats"). by: by when, in ${to}, as a short phrase, only when it was said. to: whom it is for, by name, only when the call named them. start: a meeting's start as YYYY-MM-DDTHH:MM on the person's clock; without a day and an hour said, it is a task, not a meeting.`,
    "Never make up a name, an amount, a price or a date.",
    `It is now ${context.now}, ${context.zone}.${noted ? ` Given already, not again: ${noted}.` : ""}`,
  ].join("\n");
}

/** The prompt for the person's line alone, in a call nobody needs translated. */
export function promisePrompt(
  line: string,
  before: readonly string[],
  context: PromiseContext,
  to: string,
): string {
  return [
    "One line of a call, as it was recognised from speech, and the lines just before it.",
    promiseRules(context, to),
    "",
    ...(before.length ? [`Before:\n${before.join("\n")}`, ""] : []),
    `Line:\n(me) ${line}`,
  ].join("\n");
}

/** The first `max` characters of `value` as one line; nothing for anything but text. */
const words = (value: unknown, max: number): string => {
  if (typeof value !== "string") return "";
  const line = value.replace(/\s+/gu, " ").trim();
  return [...line].length > max ? `${[...line].slice(0, max - 1).join("")}…` : line;
};

/** The promise `value` gives, or undefined when it reads as none. */
export function promiseOf(value: unknown): CallPromise | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const given = value as Record<string, unknown>;
  const what = words(given.what, MAX_WHAT);
  const kind = KINDS.find((k) => k === given.kind);
  if (!kind || !what) return undefined;
  const start = LOCAL_TIME.test(String(given.start)) ? String(given.start) : undefined;
  const timed = start !== undefined && !Number.isNaN(Date.parse(start));
  const { minutes } = given;
  const by = words(given.by, MAX_WORDS);
  const to = words(given.to, MAX_WORDS);
  const place = words(given.place, MAX_WORDS);
  return {
    // A meeting without a time is something to settle, not an event to make.
    kind: kind === "meeting" && !timed ? "task" : kind,
    what,
    ...(by ? { by } : {}),
    ...(to ? { to } : {}),
    ...(kind === "meeting" && timed ? { start } : {}),
    ...(typeof minutes === "number" && Number.isInteger(minutes) && minutes >= 5
      ? { minutes }
      : {}),
    ...(place ? { place } : {}),
  };
}

/** The words of `text` in one order, so "견적서 (40석)" is the "40석 견적서" it was before. */
const bare = (text: string) =>
  text
    .toLocaleLowerCase()
    .split(/[\s\p{P}]+/u)
    .sort()
    .join("");

/** Whether `promise` is one of `noted` already: the same meeting time, or the same thing. */
export function isNoted(promise: CallPromise, noted: readonly CallPromise[]): boolean {
  return noted.some((p) => {
    if (p.kind !== promise.kind) return false;
    if (p.kind === "meeting" && p.start) return p.start === promise.start;
    const [a, b] = [bare(p.what), bare(promise.what)];
    return a === b || (Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a)));
  });
}

/**
 * Words a promise is made with, in each language the calls are heard in: a line of the person's
 * with none of them asks no brain anything when nothing else has to be asked of it (the words are
 * only a sieve; the brain decides).
 */
const MAKES: Record<Language, RegExp> = {
  ko: /게요|겠습니다|겠어요|기로|할게|갈게|볼게|줄게|둘게|좋아요|좋습니다|괜찮아요|됩니다|돼요|네|응|그래요/u,
  en: /\b(i['’]?ll|i will|we['’]?ll|we will|i can|let me|i['’]?m going to|will do|works|sounds good|sure|yes|yep|yeah|okay|ok|deal|see you|perfect|great)\b/iu,
  ja: /ます|ましょう|はい|いいです|大丈夫|了解|承知/u,
  zh: /我会|我来|好的|可以|没问题|行|发给|会发|是的/u,
  // A \b stands beside a to z only, and ç is none of them.
  fr: /(?<!\p{L})(je vais|j(e |['’])(\p{L}+[ '’]){0,2}\p{L}+rai|je m['’]en (occupe|charge)|on va|nous (\p{L}+[ '’]){0,2}\p{L}+rons|d['’]accord|oui|ça marche|parfait|entendu)(?!\p{L})/iu,
  de: /\b(ich werde|ich \p{L}+e|wir \p{L}+en|mache ich|ja|passt|klar|gerne|einverstanden|in ordnung|perfekt)\b/iu,
};

export const mayPromise = (line: string, lang: Language): boolean => MAKES[lang].test(line);

/** Most of the line's words, or characters where words are not spaced, are in the other's. */
const ECHO = 2 / 3;
/** So many words the same are no chance, however long the other line is. */
const ECHO_WORDS = 5;

/**
 * Whether the microphone's `line` is the others' voice from the speakers: one of their latest
 * lines heard again, not the person taking up a word or two of it ("Tuesday at ten, then").
 */
export function isTheirs(line: string, theirs: readonly string[]): boolean {
  const parts = (text: string) => {
    const plain = text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]+/gu, " ")
      .trim();
    const spaced = plain.split(/\s+/u).filter(Boolean);
    return /[぀-ヿ㐀-鿿]/u.test(plain) ? [...plain.replace(/\s+/gu, "")] : spaced;
  };
  const mine = parts(line);
  if (mine.length < 2) return false;
  return theirs.some((other) => {
    const known = parts(other);
    const same = mine.filter((word) => known.includes(word)).length;
    if (same < mine.length * ECHO) return false;
    return same >= Math.min(ECHO_WORDS, known.length * ECHO);
  });
}
