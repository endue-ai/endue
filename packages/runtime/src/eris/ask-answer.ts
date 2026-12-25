/**
 * The person's answer to what Eris asks, read from their next typed or spoken line (ADR 0621, ADR
 * 0623): yes (once), for this conversation, no, later, all of them; an unclear line ("음", "응
 * 아니"); or the two-digit number a tier 3 question shows. A no that says more ("아니, 제목만 바꿔서
 * 보내") carries its line; a cut-in word ("잠깐") is no answer. A line that reads as none of them is no
 * answer and goes on to Eris. No model reads it: these lists decide, in the desk's six languages.
 */
import type { Language } from "@endue-ai/bridge";

export type Reading =
  | { kind: "yes" | "conversation" | "later" | "all" | "unclear" }
  | { kind: "no"; line?: string }
  | { kind: "number"; n: number };

/** Longer lines are what the person wants said, not a plain answer. */
const MAX_CHARS = 24;
const MAX_WORDS = 4;
/** Chinese and Japanese are read by how a line starts, so only very short lines count. */
const MAX_CJK = 8;
/** A no that says more is still a reply, not a new errand. */
const MAX_LINE = 200;

/**
 * Words that say to go ahead with what she asked about, by name (ADR 0920): a yes, and one that
 * counts as the answer while her question waits, after the seconds a plain yes has.
 */
const GO = new Set(
  (
    "진행해 진행해줘 진행해요 진행하자 진행시켜 계속해 계속해줘 계속해요 허용 허용해 허용해줘 " +
    "허락해 승인 승인해 실행해 실행해줘 proceed continue approve allow vas-y autorise autoriser " +
    "approuve approuver continuez continuer weiter fortfahren erlaube erlauben genehmige genehmigen"
  ).split(" "),
);
/** Going ahead said as a noun: an answer only as the whole line ("진행"), never "진행 상황". */
const GO_ALONE = new Set(["진행", "계속", "허락", "실행"]);
/** "허용 안 함", "진행하지 마": going ahead, said with a not. */
const GO_STEM = /^(진행|계속|허용|허락|승인|실행)/u;
const KO_NOT = /(안|못)\s?(해|함|할|돼|됨|하)|하지\s?마|말아|말고|지\s?않/u;
const CJK_GO_WORDS = "進めて|続けて|実行して|許可|许可|继续|执行|允许|进行";
const CJK_GO = new RegExp(`^(${CJK_GO_WORDS})`, "u");
const YES = new Set([
  ...(
    "응 어 네 넵 예 웅 ㅇㅇ 그래 그래요 좋아 좋아요 좋지 오케이 해 해줘 해줘요 부탁해 그렇게 해봐 " +
    "yes yeah yep yup sure ok okay please go oui ouais d'accord ja gerne bitte klar mach los"
  ).split(" "),
  ...GO,
]);
const NO = new Set(
  (
    "아니 아니야 아니요 아뇨 노 안돼 하지마 괜찮아 됐어 싫어 그만 패스 취소 " +
    "no nope nah don't cancel stop non annule pas nein nicht abbrechen"
  ).split(" "),
);
const LATER = [
  "나중에",
  "이따",
  "조금있다",
  "좀있다",
  "있다가",
  "later",
  "notnow",
  "inabit",
  "plustard",
  "pasmaintenant",
  "später",
  "nichtjetzt",
];
const HESITATE = new Set(
  "음 흠 글쎄 뭐 뭐라고 어어 hmm um uh erm what maybe euh bof ähm hm".split(" "),
);
/** Words that cut her off (JV-02c): never an answer. */
const CUT_IN = new Set("잠깐 잠깐만 잠시만 wait hold attends attendez warte moment".split(" "));
/** For this conversation (the card's "Allow for this conversation"), by its words run together. */
const CONVERSATION = [
  "이번대화",
  "대화동안",
  "대화하는동안",
  "thisconversation",
  "theconversation",
  "この会話",
  "这次对话",
  "本次对话",
  "cetteconversation",
  "diesesgespräch",
  "diesengespräch",
  "diesemgespräch",
];
/** All of them: an all-word, alone or with a yes-word, and no stop-word. */
const ALL = new Set("다 전부 모두 all everything 全部 tout tous toutes alle alles".split(" "));
const ALL_WITH = new Set(
  "해 해줘 허용 허락 승인 진행 yes allow approve to of them go oui ja お願い 可以 好".split(" "),
);
const STOP_WORDS = /멈춰|중지|그만|stop|止め|停|arrête|stopp|halt/u;
/** A word that changes what is about to happen: not a yes; with a no or alone, a no that says more. */
const CHANGE = [
  "바꿔",
  "바꾸",
  "말고",
  "대신",
  "고쳐",
  "빼고",
  "수정",
  "근데",
  "instead",
  "change",
  "but ",
  "except",
  "rather",
  "変えて",
  "代わりに",
  "じゃなくて",
  "改成",
  "换成",
  "改一下",
  "plutôt",
  "au lieu",
  "mais ",
  "statt",
  "ändere",
  "sondern",
  "aber ",
];
const CJK = /[぀-ヿ㐀-鿿]/u;
const CJK_CUT_IN = /^(ちょっと待|待って|等一下|等等|稍等)/u;
const CJK_LATER = /^(後で|あとで|また後で|等会|稍后|回头|以后再说)/u;
const CJK_NO = /^(いいえ|いや|やめて|結構|不|别|算了)/u;
const CJK_YES = new RegExp(
  `^(はい|うん|ええ|お願い|どうぞ|好|是的|行|可以|对|${CJK_GO_WORDS})`,
  "u",
);
/** "許可しない", "不要继续": a not after going ahead. */
const CJK_NOT = /(しない|しません|ないで|やめ|不要|不用)/u;
const CJK_HESITATE = /^(えっと|うーん|ええと|嗯\?|这个|那个)/u;

const plain = (line: string) =>
  line
    .toLowerCase()
    .replace(/[’`]/gu, "'")
    .replace(/[.,!?~…。！？、，]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();

/** What `line` answers, or undefined when it is no answer. */
export function readAnswer(line: string, lang: Language): Reading | undefined {
  const text = plain(line);
  if (!text) return undefined;
  const words = text.split(" ");
  const first = words[0] ?? "";
  if (CUT_IN.has(first) || CJK_CUT_IN.test(text)) return undefined;
  const n = spokenNumber(text, lang) ?? spokenNumber(first, lang);
  if (n !== undefined && n >= 10 && n <= 99) return { kind: "number", n };
  const joined = words.join("");
  const yes = words.some((w) => YES.has(w));
  const no = words.some((w) => NO.has(w));
  if (text.length <= MAX_LINE && CONVERSATION.some((c) => joined.includes(c)))
    return no ? { kind: "unclear" } : { kind: "conversation" };
  if (isAll(words, text)) return { kind: "all" };
  const changes = text.length <= MAX_LINE && CHANGE.some((cue) => `${text} `.includes(cue));
  const opensNo = NO.has(first);
  const opensYes = YES.has(first);
  const more = words.length >= MAX_WORDS && text.length <= MAX_LINE;
  if ((opensNo && (more || changes)) || (changes && !opensYes))
    return { kind: "no", line: line.trim() };
  if (opensYes && (more || changes)) return { kind: "unclear" };
  if (CJK.test(text)) return cjk(text);
  if (text.length > MAX_CHARS || words.length > MAX_WORDS) return undefined;
  // "don't continue", "nicht weiter", "허용 안 함": going ahead by name, with a not, is a no.
  const goes = words.filter((w) => YES.has(w)).every((w) => GO.has(w));
  if (no && yes && goes && !opensYes) return { kind: "no" };
  if (GO_STEM.test(first) && KO_NOT.test(text)) return { kind: "no" };
  if (words.length === 1 && GO_ALONE.has(first)) return { kind: "yes" };
  if ((opensYes && no && !opensNo) || (opensNo && yes && !opensYes)) return { kind: "unclear" };
  if (HESITATE.has(first)) return { kind: "unclear" };
  if (LATER.some((p) => joined.startsWith(p))) return { kind: "later" };
  if (opensNo) return { kind: "no" };
  if (opensYes) return { kind: "yes" };
  return undefined;
}

/** Whether `line` is a yes that names going ahead ("진행해", "proceed"), not a plain "응". */
export function saysGo(line: string, lang: Language): boolean {
  if (readAnswer(line, lang)?.kind !== "yes") return false;
  const text = plain(line);
  const words = text.split(" ");
  return words.some((w) => GO.has(w)) || GO_ALONE.has(text) || CJK_GO.test(text);
}

/** "다 해", "all of them", "全部": an all-word with nothing but yes-words, and no stop. */
function isAll(words: string[], text: string): boolean {
  if (STOP_WORDS.test(text) || words.length > MAX_WORDS) return false;
  const cjkAll = /^(全部|全て|すべて)/u.test(text) && text.length <= MAX_CJK;
  if (cjkAll) return true;
  return (
    words.some((w) => ALL.has(w)) && words.every((w) => ALL.has(w) || ALL_WITH.has(w) || YES.has(w))
  );
}

function cjk(text: string): Reading | undefined {
  if (text.length > MAX_CJK) return undefined;
  if (CJK_HESITATE.test(text)) return { kind: "unclear" };
  if (CJK_LATER.test(text)) return { kind: "later" };
  if (CJK_NO.test(text)) return { kind: "no" };
  if (CJK_GO.test(text) && CJK_NOT.test(text)) return { kind: "no" };
  if (CJK_YES.test(text)) return { kind: "yes" };
  return undefined;
}

const ONES =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");

/** The number 0 to 99 a word says: digits (half or full width), Korean, Japanese, Chinese or English. */
export function spokenNumber(word: string, lang: Language): number | undefined {
  const text = word
    .replace(/[０-９]/gu, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0))
    .replace(/[\s-]/gu, "")
    .toLowerCase();
  if (/^\d{1,2}$/u.test(text)) return Number(text);
  return NUMBER_WORDS[lang]?.(text);
}

/** How each language that says numbers in words says 0 to 99. */
const NUMBER_WORDS: Partial<Record<Language, (text: string) => number | undefined>> = {
  ko: (text) => sino(text, "영일이삼사오육칠팔구", "십"),
  ja: (text) => sino(text, "〇一二三四五六七八九", "十"),
  zh: (text) => sino(text, "〇一二三四五六七八九", "十"),
  en: (text) => english(text),
};

/** Digits before their ten, as 사십이 and 四十二 say 42. */
function sino(text: string, digits: string, ten: string): number | undefined {
  const at = text.indexOf(ten);
  const digit = (c: string | undefined) => (c ? digits.indexOf(c) : -1);
  if (at < 0) return text.length === 1 && digit(text) >= 0 ? digit(text) : undefined;
  const [tens, ones] = [text.slice(0, at), text.slice(at + 1)];
  if (tens.length > 1 || ones.length > 1) return undefined;
  const t = tens ? digit(tens) : 1;
  const o = ones ? digit(ones) : 0;
  return t > 0 && o >= 0 ? t * 10 + o : undefined;
}

function english(text: string): number | undefined {
  const one = ONES.indexOf(text);
  if (one >= 0) return one;
  const ten = TENS.findIndex((t) => text.startsWith(t));
  if (ten < 0) return undefined;
  const rest = text.slice(TENS[ten]?.length ?? 0);
  const ones = rest ? ONES.indexOf(rest) : 0;
  return ones >= 0 && ones < 10 ? (ten + 2) * 10 + ones : undefined;
}
