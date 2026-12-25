/**
 * What her voice reads of a sentence: the soul text stays as written, and endue AI is given the
 * sentence as it is said aloud. Markdown marks go (emphasis, headings, list and quote marks; a link
 * keeps its label). Code is not read: a fenced block, across sentences until it closes, and inline
 * code that is long or looks like code. A web address is read as its site. Emoji go. A unit after a
 * number, and a range between two numbers, are read as words of the language. Digits stay digits,
 * which endue AI reads. A sentence with nothing left to read is soul text only (`""`). Her
 * reply's first sentence, when it is long, is asked for as two pieces (`firstParts`).
 */
import type { Language } from "@endue-ai/bridge";
import { msPerChar } from "./mouth";
import { firstPieces, MAX_SPEECH_CHARS, pieces } from "./speech-pieces";

/** A unit after a number, as each language says it: one word, or singular and plural. */
type Said = string | readonly [one: string, many: string];
const UNITS: Record<string, Record<Language, Said>> = {
  km: unit(
    "킬로미터",
    ["kilometer", "kilometers"],
    "キロメートル",
    "公里",
    ["kilomètre", "kilomètres"],
    "Kilometer",
  ),
  cm: unit(
    "센티미터",
    ["centimeter", "centimeters"],
    "センチメートル",
    "厘米",
    ["centimètre", "centimètres"],
    "Zentimeter",
  ),
  mm: unit(
    "밀리미터",
    ["millimeter", "millimeters"],
    "ミリメートル",
    "毫米",
    ["millimètre", "millimètres"],
    "Millimeter",
  ),
  kg: unit(
    "킬로그램",
    ["kilogram", "kilograms"],
    "キログラム",
    "千克",
    ["kilogramme", "kilogrammes"],
    "Kilogramm",
  ),
  KB: unit(
    "킬로바이트",
    ["kilobyte", "kilobytes"],
    "キロバイト",
    "千字节",
    ["kilooctet", "kilooctets"],
    "Kilobyte",
  ),
  MB: unit(
    "메가바이트",
    ["megabyte", "megabytes"],
    "メガバイト",
    "兆字节",
    ["mégaoctet", "mégaoctets"],
    "Megabyte",
  ),
  GB: unit(
    "기가바이트",
    ["gigabyte", "gigabytes"],
    "ギガバイト",
    "千兆字节",
    ["gigaoctet", "gigaoctets"],
    "Gigabyte",
  ),
  TB: unit(
    "테라바이트",
    ["terabyte", "terabytes"],
    "テラバイト",
    "太字节",
    ["téraoctet", "téraoctets"],
    "Terabyte",
  ),
  ms: unit(
    "밀리초",
    ["millisecond", "milliseconds"],
    "ミリ秒",
    "毫秒",
    ["milliseconde", "millisecondes"],
    ["Millisekunde", "Millisekunden"],
  ),
  "km/h": unit(
    "시속 킬로미터",
    ["kilometer per hour", "kilometers per hour"],
    "キロメートル毎時",
    "公里每小时",
    ["kilomètre par heure", "kilomètres par heure"],
    ["Kilometer pro Stunde", "Kilometer pro Stunde"],
  ),
  "°C": unit(
    "도",
    ["degree Celsius", "degrees Celsius"],
    "度",
    "摄氏度",
    ["degré Celsius", "degrés Celsius"],
    ["Grad Celsius", "Grad Celsius"],
  ),
  "°F": unit(
    "화씨 도",
    ["degree Fahrenheit", "degrees Fahrenheit"],
    "華氏度",
    "华氏度",
    ["degré Fahrenheit", "degrés Fahrenheit"],
    ["Grad Fahrenheit", "Grad Fahrenheit"],
  ),
};

function unit(ko: Said, en: Said, ja: Said, zh: Said, fr: Said, de: Said): Record<Language, Said> {
  return { ko, en, ja, zh, fr, de };
}

/** Languages that put a space between a number and its unit's word. */
const SPACED: ReadonlySet<Language> = new Set(["en", "fr", "de"]);
const RANGE: Record<Language, string> = {
  ko: "$1에서 $2",
  en: "$1 to $2",
  ja: "$1から$2",
  zh: "$1到$2",
  fr: "$1 à $2",
  de: "$1 bis $2",
};

const FENCE = "```";
const LINK = /\[([^\]]+)\]\([^)\s]+\)/g;
const URL = /\b(?:https?:\/\/|www\.)[^\s<>"'`)\]]+/giu;
/** What ends a sentence or clause after an address, which is not part of it. */
const TRAIL = /[.,!?;:。！？、，]+$/u;
const INLINE = /`([^`]*)`/g;
/** Inline code read aloud: a few words, nothing that reads as code. */
const WORDY = /^[\p{L}\p{N} .,'-]{1,32}$/u;
/** Inline code that is one path or file name: its last part is read (`dist/` as "dist"). */
const PATH = /^[\p{L}\p{N}._/-]{1,40}$/u;
const STRONG = /(\*\*|~~)(?=\S)(.+?)(?<=\S)\1/g;
const STAR = /\*(?=\S)([^*]+?)(?<=\S)\*/g;
const UNDERSCORE = /(?<![\p{L}\p{N}_])(__?)(?=\S)(.+?)(?<=\S)\1(?![\p{L}\p{N}_])/gu;
/** Marks that start a heading, a list item or a quote. */
const LEAD = /(^|\s)(?:#{1,6}|[*+•]|>)\s+/g;
/** A list item's mark where a sentence starts ("- ", "1. "): her voice read it as a word. */
const LIST_START = /^\s*(?:[-–—]|\d{1,2}[.)])\s+/u;
const ARROW = /\s*(?:→|->|=>|⇒)\s*/g;
const EMOJI = /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]|\u{FE0F}|\u{200D}|\u{20E3}/gu;
const NUMBER_UNIT = /(\d)\s?(km\/h|km|cm|mm|kg|KB|MB|GB|TB|ms|°C|°F)(?![\p{Script=Latin}\p{N}])/gu;
const NUMBER_RANGE = /(\d)\s*[~～–]\s*(\d)/g;

/** What is read of `text`, and whether a code fence is still open after it. */
export function readAloud(
  text: string,
  lang: Language,
  fenced = false,
): { text: string; fenced: boolean } {
  let out = "";
  let inside = fenced;
  // Outside a fence, text is read; inside, it is skipped, until the next fence mark.
  for (const [i, run] of text.split(FENCE).entries()) {
    if (i > 0) inside = !inside;
    if (!inside) out += ` ${run} `;
  }
  return { text: plain(out, lang), fenced: inside };
}

function plain(text: string, lang: Language): string {
  const said = text
    .replace(LINK, "$1")
    .replace(URL, site)
    .replace(INLINE, (_, code: string) => inline(code.trim()))
    .replace(STRONG, "$2")
    .replace(STAR, "$1")
    .replace(UNDERSCORE, "$2")
    .replace(LEAD, "$1")
    .replace(LIST_START, "")
    .replace(ARROW, ", ")
    .replace(EMOJI, "")
    .replace(NUMBER_RANGE, RANGE[lang])
    .replace(
      NUMBER_UNIT,
      (whole, digit: string, mark: string, at: number, all: string) =>
        unitWord(digit, mark, lang, numberBefore(all, at)) ?? whole,
    )
    .replace(/\s+([,.!?。！？、，])/g, "$1")
    .replace(/([,，、])(?:\s*[,，、])+/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[,，、]\s*/, "");
  return /[\p{L}\p{N}]/u.test(said) ? said : "";
}

/** A web address read as its site (`example.com`), keeping what ends the sentence after it. */
function site(address: string): string {
  const tail = TRAIL.exec(address)?.[0] ?? "";
  const host = address
    .slice(0, address.length - tail.length)
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .split(/[/?#]/)[0];
  return `${host ?? ""}${tail}`;
}

/** What is read of inline code: a few words as they are, a path's last part, else nothing. */
function inline(code: string): string {
  if (WORDY.test(code)) return code;
  if (!PATH.test(code)) return " ";
  return code.split("/").filter(Boolean).at(-1) ?? " ";
}

/** The number that ends at `at` + 1 in `all` (`1`, `2.5`). */
function numberBefore(all: string, at: number): string {
  return /[\d.,]*\d$/.exec(all.slice(0, at + 1))?.[0] ?? "";
}

function unitWord(digit: string, mark: string, lang: Language, number: string): string | null {
  const said = UNITS[mark]?.[lang];
  if (said === undefined) return null;
  const word = typeof said === "string" ? said : number === "1" ? said[0] : said[1];
  return `${digit}${SPACED.has(lang) ? " " : ""}${word}`;
}

/**
 * `part` as it shows and as it is read, each read within what endue AI speaks at once: a part that
 * grew past it read aloud (units said in words) shows in smaller pieces, each read on its own.
 */
export function readParts(
  part: string,
  lang: Language,
  fenced = false,
): { parts: [shown: string, said: string][]; fenced: boolean } {
  const whole = readAloud(part, lang, fenced);
  if (whole.text.length <= MAX_SPEECH_CHARS)
    return { parts: [[part, whole.text]], fenced: whole.fenced };
  const max = Math.max(1, Math.floor((part.length * MAX_SPEECH_CHARS) / whole.text.length) - 1);
  const parts: [string, string][] = [];
  let open = fenced;
  for (const piece of pieces(part, lang, max)) {
    const read = readParts(piece, lang, open);
    open = read.fenced;
    parts.push(...read.parts);
  }
  return { parts, fenced: open };
}

/**
 * Her reply's first piece takes at most this long to say: a longer first sentence is cut where a
 * clause ends, so her first sound waits for a shorter clip (`firstPieces`, ADR 0515).
 */
export const FIRST_PIECE_MS = 4000;
/** Neither side of that cut takes less than this to say: a clip of a word or two sounds clipped. */
export const LEAST_PIECE_MS = 1200;

/**
 * Her reply's first sentence as it is asked for: once cut where a clause ends when it is long. A
 * cut that would read differently (inside a link, a web address, marks or code) leaves it whole.
 */
export function firstParts(sentence: string, lang: Language, fenced = false): string[] {
  const per = msPerChar(lang);
  const cut = firstPieces(
    sentence,
    Math.floor(FIRST_PIECE_MS / per),
    Math.ceil(LEAST_PIECE_MS / per),
  );
  if (cut.length < 2) return cut;
  const read = (list: string[]) => {
    let open = fenced;
    return list
      .flatMap((piece) => {
        const parts = readParts(piece, lang, open);
        open = parts.fenced;
        return parts.parts.map(([, said]) => said);
      })
      .join("")
      .replace(/\s+/gu, "");
  };
  return read(cut) === read([sentence]) ? cut : [sentence];
}
