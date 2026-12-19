/**
 * What was on screen by voice, without a brain (ADR 0834): "stop remembering" and "forget the
 * last ten minutes", in the desk's six languages. A stop is one of a few whole lines; a forget is
 * a short line with a verb that forgets and a number of minutes or hours (digits or words), so
 * "그 부분 지워" is no forget. Anything else goes to her as a line.
 */

export type SeenIntent = { kind: "stop" } | { kind: "forget"; minutes: number };

/** The longest forget line read here, in characters; a longer one is hers to read. */
const LONGEST = 60;
/** A week, the most a forget reaches back. */
const WEEK = 7 * 24 * 60;

const STOP = [
  "stop remembering",
  "stop remembering the screen",
  "stop remembering my screen",
  "stop remembering what's on my screen",
  "don't remember the screen",
  "don't remember my screen",
  "turn off screen memory",
  "기억 그만",
  "기억 그만해",
  "기억 그만해줘",
  "기억하지 마",
  "그만 기억해",
  "기억 멈춰",
  "화면 기억 그만",
  "화면 기억 그만해",
  "화면 기억 그만해줘",
  "화면 기억 꺼",
  "화면 기억 꺼줘",
  "화면 기억하지 마",
  "화면 기억 멈춰",
  "覚えるのをやめて",
  "画面を覚えるのをやめて",
  "画面を覚えないで",
  "覚えないで",
  "画面の記憶をオフにして",
  "别再记了",
  "别记了",
  "停止记住屏幕",
  "不要记住屏幕",
  "别记住屏幕",
  "arrête de mémoriser",
  "arrête de mémoriser l'écran",
  "ne mémorise plus l'écran",
  "arrête de te souvenir de l'écran",
  "hör auf, dir den Bildschirm zu merken",
  "merk dir den Bildschirm nicht mehr",
  "Bildschirm nicht mehr merken",
];

/** Words that forget, as they appear in a line. */
const FORGET = [
  "forget",
  "잊어",
  "잊어줘",
  "지워",
  "삭제해",
  "忘れて",
  "消して",
  "忘掉",
  "忘记",
  "删掉",
  "删除",
  "oublie",
  "efface",
  "vergiss",
  "lösch",
];

/** Numbers in words, and what they are. Latin ones stand alone; the others join their unit. */
const LATIN: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  five: 5,
  ten: 10,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  sixty: 60,
  un: 1,
  une: 1,
  deux: 2,
  trois: 3,
  cinq: 5,
  dix: 10,
  quinze: 15,
  vingt: 20,
  trente: 30,
  soixante: 60,
  ein: 1,
  eine: 1,
  zwei: 2,
  drei: 3,
  fünf: 5,
  zehn: 10,
  fünfzehn: 15,
  zwanzig: 20,
  dreißig: 30,
  sechzig: 60,
};
/** Korean numbers for minutes (one syllable alone says too much: 이 분 is "this person"). */
const KO_MINUTES: Record<string, number> = {
  오: 5,
  십: 10,
  십오: 15,
  이십: 20,
  삼십: 30,
  사십: 40,
  오십: 50,
  육십: 60,
};
/** Korean numbers for hours. */
const KO_HOURS: Record<string, number> = { 한: 1, 두: 2, 세: 3 };
const HAN: Record<string, number> = {
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  五: 5,
  十: 10,
  十五: 15,
  二十: 20,
  三十: 30,
  四十: 40,
  五十: 50,
  六十: 60,
  半: 0.5,
};

const MINUTE = ["minutes", "minute", "mins", "min", "minuten", "분", "分钟", "分間", "分"];
const HOUR = [
  "hours",
  "hour",
  "heures",
  "heure",
  "stunden",
  "stunde",
  "시간",
  "時間",
  "小时",
  "小時",
];
/** The last hour, said without a number. */
const LAST_HOUR = ["the last hour", "the past hour", "la dernière heure", "die letzte stunde"];

const PUNCTUATION = /[.!?,;:。！？，、「」"“”‘’«»„]/g;
const plain = (text: string) =>
  text.normalize("NFC").toLowerCase().replace(PUNCTUATION, "").replace(/\s+/g, "").trim();
const spaced = (text: string) =>
  text.normalize("NFC").toLowerCase().replace(PUNCTUATION, " ").replace(/\s+/g, " ").trim();
const STOPS = new Set(STOP.map(plain));

const longestFirst = (words: string[]) => [...words].sort((a, b) => b.length - a.length);
const literal = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const alternatives = (words: string[]) => longestFirst(words).map(literal).join("|");

const NUMBER = alternatives([
  ...Object.keys(LATIN),
  ...Object.keys(KO_MINUTES),
  ...Object.keys(KO_HOURS),
  ...Object.keys(HAN),
]);
/**
 * A number, then perhaps French's "dernières", then its unit. A Latin word or digit before it
 * means it is part of another word ("often minutes" holds no ten).
 */
const DURATION = new RegExp(
  `(?<![a-z\\u00df-\\u00ff0-9])(\\d+|${NUMBER})\\s*(?:derni[eè]re?s?\\s+)?(${alternatives([...MINUTE, ...HOUR])})`,
  "u",
);

/** How many minutes `number` of `unit` is; none for a number that cannot go with it. */
function minutesOf(number: string, unit: string): number | undefined {
  const hours = HOUR.includes(unit);
  if (/^\d+$/.test(number)) return Number(number) * (hours ? 60 : 1);
  const korean = hours ? KO_HOURS[number] : KO_MINUTES[number];
  const value = LATIN[number] ?? HAN[number] ?? korean;
  if (value === undefined) return undefined;
  return value * (hours ? 60 : 1);
}

/** What `line` asks of the screen's memory, when it is one of these lines. */
export function seenIntent(line: string): SeenIntent | null {
  if (STOPS.has(plain(line))) return { kind: "stop" };
  const text = spaced(line);
  if (text.length > LONGEST || !FORGET.some((verb) => text.includes(verb))) return null;
  if (LAST_HOUR.some((said) => text.includes(said))) return { kind: "forget", minutes: 60 };
  const found = DURATION.exec(text);
  const number = found?.[1];
  const unit = found?.[2];
  if (!number || !unit) return null;
  const minutes = minutesOf(number, unit);
  if (!minutes || minutes < 1) return null;
  return { kind: "forget", minutes: Math.min(Math.round(minutes), WEEK) };
}
