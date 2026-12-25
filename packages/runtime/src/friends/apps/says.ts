/**
 * The person's answer to "shall I open it?" in the question's own words (ADR 0964): "열어 줘",
 * "open it". What it does not know is read as any answer is (`ask-answer.ts`); one with a not in it
 * is a no.
 */
import type { Language } from "@endue-ai/bridge";

/** Longer lines say more than an answer does. */
const MOST = 30;

const OPENS: Record<Language, RegExp> = {
  ko: /^(?:응|네|어|그래|좋아)?\s*(?:이거|그거|지금|바로|한번)?\s*열어\s*(?:줘|줘요|주세요|봐|봐요|요|보자|볼래|볼게)?$/u,
  en: /^(?:yes|ok|okay|sure|please|go ahead)?\s*(?:and\s*)?(?:please\s*)?open\s*(?:it|that|the app|it up)?(?:\s*(?:now|please))?$/u,
  ja: /^(?:はい|うん|ええ)?(?:それ)?(?:を)?開いて(?:ください|みて|いいよ|いいです)?$/u,
  zh: /^(?:好|好的|是|对)?(?:现在)?打开(?:吧|它|看看)?$/u,
  fr: /^(?:oui|ok|d'accord)?\s*(?:ouvre|ouvrez|ouvrir)(?:[\s-]*(?:le|la))?$/u,
  de: /^(?:ja|ok|okay)?\s*(?:bitte\s*)?(?:öffne|öffnen|aufmachen|mach)(?:\s*(?:es|sie|auf|jetzt|bitte))*$/u,
};
const OPEN = /열|\bopen\b|開|打开|ouvr|öffn|mach/u;
const NOT =
  /(?:지\s*마|지\s*말|안\s*열|취소|\bnot\b|\bdon'?t\b|\bno\b|\bnever\b|ない|しない|不|别|\bpas\b|\bnon\b|\bnicht\b|\bnein\b)/u;

export function opens(line: string, lang: Language): "yes" | "no" | undefined {
  const text = line
    .toLocaleLowerCase()
    .replace(/[.!?,~…。！？、，]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  if (!text || [...text].length > MOST) return undefined;
  if (OPEN.test(text) && NOT.test(text)) return "no";
  return OPENS[lang].test(text) || OPENS.en.test(text) ? "yes" : undefined;
}
