/**
 * The times of day in what is said on the phone (ADR 0966), for the rules a call is held to: she
 * settles on no time the person did not ask for or pick, whatever the model or the other side says.
 * Speech gives half a day only ("7시 반", "seven thirty"), so times are compared on a twelve-hour
 * face. Reading too much only makes her ask once more; so a bare number is no time.
 */
import type { Language } from "@endue-ai/bridge";

/** Minutes past twelve on a twelve-hour face. */
export type Face = number;
const FACE = 720;

const face = (hour: number, minute: number): Face | undefined =>
  hour <= 24 && minute < 60 ? (hour * 60 + minute) % FACE : undefined;

const NUMBERS = {
  ko: ["한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열", "열한", "열두"],
  zh: ["一", "两", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二"],
  en: "one two three four five six seven eight nine ten eleven twelve".split(" "),
  fr: "une deux trois quatre cinq six sept huit neuf dix onze douze".split(" "),
  de: "eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf".split(" "),
};
const hourWords = Object.values(NUMBERS).flatMap((words) =>
  words.map((word, i) => [word, i + 1] as const),
);
const HOURS = new Map<string, number>([...hourWords, ["二", 2], ["ein", 1], ["un", 1]]);
/** The longest first, so "열한" is not read as "열". */
const oneOf = (words: readonly string[]) =>
  [...words].sort((a, b) => b.length - a.length).join("|");

const MINUTES = new Map<string, number>([
  ["반", 30],
  ["半", 30],
  ["thirty", 30],
  ["fifteen", 15],
  ["forty-five", 45],
  ["trente", 30],
  ["dreißig", 30],
  ["십오", 15],
  ["삼십", 30],
  ["사십오", 45],
  ["三十", 30],
]);

type Read = (found: RegExpExecArray) => Face | undefined;
const number = (word: string | undefined, words: Map<string, number>) =>
  word === undefined || word === "" ? 0 : (words.get(word.toLowerCase()) ?? Number(word));

const plain: Read = (m) => face(number(m[1], HOURS), number(m[2], MINUTES));
/** "half past seven", and German's "halb acht", which is the hour before. */
const half =
  (before: number): Read =>
  (m) =>
    face((number(m[1], HOURS) - before + 24) % 24, 30);

const N = "\\d{1,2}";
const EVERY: [RegExp, Read][] = [[/(?<!\d)(\d{1,2})[:h](\d{2})(?!\d)/giu, plain]];
const OF: Record<Language, [RegExp, Read][]> = {
  ko: [
    [
      new RegExp(
        `(?<![가-힣\\d])(${N}|${oneOf(NUMBERS.ko)})\\s*시(?!간)(?:\\s*(${N}|반|십오|삼십|사십오)(?:\\s*분)?)?`,
        "gu",
      ),
      plain,
    ],
  ],
  ja: [[new RegExp(`(?<!\\d)(${N})\\s*時(?!間)(?:\\s*(${N}|半)分?)?`, "gu"), plain]],
  zh: [
    [
      new RegExp(
        `(?<!\\d)(${N}|${oneOf([...NUMBERS.zh, "二"])})\\s*[点點](?:\\s*(${N}|半|三十)分?)?`,
        "gu",
      ),
      plain,
    ],
  ],
  en: [
    [
      new RegExp(
        `\\b(${N}|${oneOf(NUMBERS.en)})(?:[ .](thirty|fifteen|forty-five))?\\s*(?:o'?clock|[ap]\\.?m\\b)`,
        "giu",
      ),
      plain,
    ],
    [new RegExp(`\\b(${oneOf(NUMBERS.en)}) (thirty|fifteen|forty-five)\\b`, "giu"), plain],
    [new RegExp(`\\bhalf past (${N}|${oneOf(NUMBERS.en)})\\b`, "giu"), half(0)],
    [new RegExp(`\\bat (${N}|${oneOf(NUMBERS.en)})\\b(?!\\s*(?:people|:))`, "giu"), plain],
  ],
  fr: [
    [
      new RegExp(
        `(?<![\\p{L}\\d])(${N}|${oneOf(NUMBERS.fr)}) ?h(?:eures?)?\\b(?:\\s*(${N}|trente)\\b)?`,
        "giu",
      ),
      plain,
    ],
    [
      new RegExp(`(?<![\\p{L}\\d])(${N}|${oneOf(NUMBERS.fr)}) ?h(?:eures?)? et demie`, "giu"),
      half(0),
    ],
  ],
  de: [
    [
      new RegExp(
        `(?<![\\p{L}\\d])(${N}|ein|${oneOf(NUMBERS.de)}) Uhr(?:\\s*(${N}|dreißig)(?!\\p{L}))?`,
        "giu",
      ),
      plain,
    ],
    [new RegExp(`(?<!\\p{L})halb (${N}|${oneOf(NUMBERS.de)})(?!\\p{L})`, "giu"), half(1)],
  ],
};

/** Every time of day `text` names. */
export function clocksIn(text: string, lang: Language): Face[] {
  const found = new Set<Face>();
  // What a longer way of saying it took is not read again: "7시 반" is no "7시" as well, and
  // "sept heures et demie" no "sept heures".
  let rest = text;
  for (const [pattern, read] of [...EVERY, ...[...OF[lang]].reverse()]) {
    rest = rest.replace(pattern, (...args) => {
      const groups = args.slice(0, -2) as string[];
      const at = read(groups as unknown as RegExpExecArray);
      if (at !== undefined) found.add(at);
      return " ";
    });
  }
  return [...found];
}

/** "19:30" on a twelve-hour face; undefined for anything that is no time. */
export function faceOf(time: string): Face | undefined {
  const parts = /^(\d{2}):(\d{2})$/u.exec(time);
  return parts ? face(Number(parts[1]), Number(parts[2])) : undefined;
}

/** The runs of five digits or more in `text`, without the marks inside them: a telephone number,
 * an account, a card. */
export const longNumbers = (text: string): string[] =>
  [...text.matchAll(/\d(?:[\s.\-()]*\d){4,}/gu)].map(([run]) => run.replace(/\D/gu, ""));
