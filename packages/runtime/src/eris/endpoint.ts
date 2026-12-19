/**
 * When the person's line has ended, judged by what was heard (ADR 0611). The pause after their last
 * word that ends the line depends on how the words so far end: a line that reads complete ("메일
 * 보내줘", "open mail") ends after a short pause, one that is plainly unfinished ("메일 쓰고
 * 그리고", "and the") waits long enough for the rest, and anything else waits in between. No word
 * list is complete: a line it cannot tell about waits the middle pause, never the short one.
 */
import type { Language } from "@endue-ai/bridge";

/** The pause that ends a line that reads complete. */
export const END_COMPLETE_MS = 400;
/** The pause that ends a line it cannot tell about (no words yet, or an unknown ending). */
export const END_UNSURE_MS = 800;
/** The pause that ends a line that is plainly unfinished. */
export const END_UNFINISHED_MS = 2000;

export type LineEnd = "complete" | "unsure" | "unfinished";

const set = (words: string) => new Set(words.split(" "));

/** Words a line does not end on: conjunctions, articles, prepositions, fillers. */
const OPEN_WORDS: Partial<Record<Language, Set<string>>> = {
  en: set(
    "and but or so because then the a an to of for with in on at from by into about than as if when my your his her their our is are was were am be i we um uh er like",
  ),
  fr: set(
    "et mais ou donc car puis le la les un une des de du à au aux pour avec dans sur en par mon ma mes ton ta tes son sa ses notre votre leur que qui si quand je tu il elle nous vous ils elles ce cette euh",
  ),
  de: set(
    "und aber oder denn dann also weil dass der die das den dem des ein eine einen einem einer zu von für mit in im auf an am bei nach aus über mein meine dein deine sein seine wenn ob ich du er sie wir ihr äh ähm",
  ),
  ko: set(
    "그리고 그런데 근데 그래서 그러면 그럼 그러니까 그리구 아니면 또 또는 혹은 및 그다음 다음에 음 어 그 저 아 에 뭐 저기",
  ),
};

/** Korean nouns that end as a connective or particle does. */
const KO_NOUNS = set("문서 보고서 순서 최고 광고 창고");
/** Korean endings that leave a line open: connectives and the particles a verb must follow. */
const KO_OPEN_ENDINGS = [
  "는데",
  "은데",
  "지만",
  "거나",
  "면서",
  "니까",
  "려고",
  "도록",
  "에서",
  "에게",
  "한테",
  "으로",
  "이랑",
  "고",
  "서",
  "면",
  "며",
  "을",
  "를",
  "은",
  "는",
  "에",
];
/** Korean sentence endings. */
const KO_DONE_ENDINGS = [
  "요",
  "다",
  "까",
  "줘",
  "죠",
  "해",
  "래",
  "니",
  "자",
  "라",
  "봐",
  "지",
  "네",
  "야",
  "어",
  "아",
  "켜",
  "꺼",
  "게",
  "걸",
  "군",
  "냐",
];
/** Japanese and Chinese: particles and conjunctions a line does not end on, and its endings. */
const JA_OPEN = [
  "けど",
  "から",
  "ので",
  "たら",
  "それで",
  "そして",
  "あと",
  "えっと",
  "あの",
  "を",
  "に",
  "へ",
  "は",
  "が",
  "と",
  "で",
  "も",
];
const JA_DONE = ["ます", "です", "ください", "ました", "した", "だ", "よ", "ね", "か"];
const ZH_OPEN = [
  "还有",
  "然后",
  "但是",
  "可是",
  "所以",
  "因为",
  "如果",
  "或者",
  "那个",
  "这个",
  "就是",
  "和",
  "跟",
  "的",
  "把",
  "给",
  "在",
  "从",
  "对",
  "嗯",
  "呃",
];
const ZH_DONE = ["吗", "呢", "吧", "了", "啊", "呀"];

const OPEN_MARK = /(?:[,，、;；:：…\-–—]|\.\.\.)$/u;
const DONE_MARK = /[.!?。！？]$/u;

/** Whether the Hangul syllable `char` ends in ㅂ, as 합니까 and 됩니까 do. */
const endsInB = (char: string | undefined) => {
  const code = (char?.codePointAt(0) ?? 0) - 0xac00;
  return code >= 0 && code < 11172 && code % 28 === 17;
};

function korean(word: string, text: string): LineEnd {
  // A short time-qualified schedule lookup is a whole question. Leave objects and
  // connectors ("일정을", "보고", "말고") to the ordinary continuation rules.
  if (/^(?:오늘|내일|모레|어제)\s+(?:아침|오전|점심|오후|저녁|밤)\s+일정$/u.test(text))
    return "complete";
  if (OPEN_WORDS.ko?.has(word)) return "unfinished";
  if (KO_NOUNS.has(word)) return "unsure";
  // 합니까 asks; 하니까 goes on.
  if (word.endsWith("니까") && endsInB(word.at(-3))) return "complete";
  if (KO_OPEN_ENDINGS.some((end) => word.endsWith(end))) return "unfinished";
  if (KO_DONE_ENDINGS.some((end) => word.endsWith(end))) return "complete";
  return "unsure";
}

function joined(text: string, open: string[], done: string[]): LineEnd {
  if (open.some((end) => text.endsWith(end))) return "unfinished";
  if (done.some((end) => text.endsWith(end))) return "complete";
  return "unsure";
}

/** How the words heard so far end, in `lang`. */
export function lineEnd(heard: string, lang: Language): LineEnd {
  const text = heard.trim();
  if (!text) return "unsure";
  if (OPEN_MARK.test(text)) return "unfinished";
  if (DONE_MARK.test(text)) return "complete";
  const joins = JOINED[lang];
  if (joins) return joined(text, joins.open, joins.done);
  const word = (text.split(/\s+/).at(-1) ?? "").toLowerCase().replace(/[^\p{L}\p{N}'’]+/gu, "");
  const ending = BY_ENDING[lang];
  if (ending) return ending(word, text);
  return OPEN_WORDS[lang]?.has(word) ? "unfinished" : "complete";
}

/** The languages written without spaces, whose line's last characters say how it ends. */
const JOINED: Partial<Record<Language, { open: string[]; done: string[] }>> = {
  ja: { open: JA_OPEN, done: JA_DONE },
  zh: { open: ZH_OPEN, done: ZH_DONE },
};
/** The languages whose last word's ending says it. */
const BY_ENDING: Partial<Record<Language, (word: string, text: string) => LineEnd>> = {
  ko: korean,
};

/** The pause after the last word that ends a line whose words so far are `heard` (ms). */
export function endSilence(heard: string, lang: Language): number {
  const end = lineEnd(heard, lang);
  return end === "complete"
    ? END_COMPLETE_MS
    : end === "unfinished"
      ? END_UNFINISHED_MS
      : END_UNSURE_MS;
}
