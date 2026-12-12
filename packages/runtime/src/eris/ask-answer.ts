/**
 * The person's answer to what Eris asks, read from their next typed or spoken line (ADR 0621):
 * yes, no or later; a change ("제목만 바꿔서 보내"); an unclear line ("음", "응 아니"); or the
 * two-digit number a tier 3 question shows. A line that reads as none of them is no answer and
 * goes on to Eris. No model reads it: these lists decide, in the desk's six languages.
 */
import type { Language } from "@endue-ai/bridge";

export type Reading =
  | { kind: "yes" | "no" | "later" | "unclear" }
  | { kind: "change"; line: string }
  | { kind: "number"; n: number };

/** Longer lines are what the person wants said, not a plain answer. */
const MAX_CHARS = 24;
const MAX_WORDS = 4;
/** Chinese and Japanese are read by how a line starts, so only very short lines count. */
const MAX_CJK = 8;
/** A change is still a reply, not a new errand. */
const MAX_CHANGE = 200;

const YES = new Set(
  (
    "응 어 네 넵 예 웅 ㅇㅇ 그래 그래요 좋아 좋아요 좋지 오케이 해 해줘 해줘요 부탁해 그렇게 " +
    "yes yeah yep yup sure ok okay please go oui ouais d'accord ja gerne bitte klar"
  ).split(" "),
);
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
  "음 흠 글쎄 잠깐 뭐 뭐라고 어어 hmm um uh erm wait what maybe euh bof ähm hm".split(" "),
);
// A word that changes what is about to happen: the line is a change, not a plain yes or no.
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
const CJK_LATER = /^(後で|あとで|また後で|等会|等一下|稍后|回头|以后再说)/u;
const CJK_NO = /^(いいえ|いや|やめて|結構|不|别|算了)/u;
const CJK_YES = /^(はい|うん|ええ|お願い|どうぞ|好|是的|行|可以|对)/u;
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
  const n = spokenNumber(text, lang) ?? spokenNumber(words[0] ?? "", lang);
  if (n !== undefined && n >= 10 && n <= 99) return { kind: "number", n };
  if (text.length <= MAX_CHANGE && CHANGE.some((cue) => `${text} `.includes(cue)))
    return { kind: "change", line: line.trim() };
  const first = words[0] ?? "";
  const yes = words.some((w) => YES.has(w));
  const no = words.some((w) => NO.has(w));
  const opens = YES.has(first) || NO.has(first);
  if (opens && words.length >= MAX_WORDS && text.length <= MAX_CHANGE)
    return { kind: "change", line: line.trim() };
  if (CJK.test(text)) return cjk(text);
  if (text.length > MAX_CHARS || words.length > MAX_WORDS) return undefined;
  if ((YES.has(first) && no && !NO.has(first)) || (NO.has(first) && yes && !YES.has(first)))
    return { kind: "unclear" };
  if (HESITATE.has(first)) return { kind: "unclear" };
  const joined = words.join("");
  if (LATER.some((p) => joined.startsWith(p))) return { kind: "later" };
  if (NO.has(first)) return { kind: "no" };
  if (YES.has(first)) return { kind: "yes" };
  return undefined;
}

function cjk(text: string): Reading | undefined {
  if (text.length > MAX_CJK) return undefined;
  if (CJK_HESITATE.test(text)) return { kind: "unclear" };
  if (CJK_LATER.test(text)) return { kind: "later" };
  if (CJK_NO.test(text)) return { kind: "no" };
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
  if (lang === "ko") return sino(text, "영일이삼사오육칠팔구", "십");
  if (lang === "ja" || lang === "zh") return sino(text, "〇一二三四五六七八九", "十");
  if (lang === "en") return english(text);
  return undefined;
}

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
