/**
 * The person's answer to "shall I send it?" in the question's own words (ADR 0951): "둘 다 보내",
 * "send both", "먼저 볼게". What it does not know is read as any answer is (`ask-answer.ts`). A
 * send with a not in it is a no: nothing goes on a line that only might mean yes.
 */
import type { Language } from "@endue-ai/bridge";

/** Longer lines say more than an answer does. */
const MOST = 30;

const SENDS: Record<Language, RegExp> = {
  ko: /^(?:응|네|어|그래|좋아)?\s*(?:(?:둘|셋|모두|전부|다|이거|그거|지금|바로)\s*)*(?:다\s*)?보내\s*(?:줘|줘요|주세요|요|도\s*돼|도\s*돼요|버려|자)?$/u,
  en: /^(?:yes|ok|okay|sure|please|go ahead)?\s*(?:and\s*)?(?:please\s*)?send\s*(?:it|them|both|all|them all|both of them|away)?(?:\s*(?:now|please|off))?$/u,
  ja: /^(?:はい|うん|ええ)?(?:両方|全部|すべて|それ)?(?:とも)?(?:を)?送って(?:ください|いいよ|いいです)?$/u,
  zh: /^(?:好|好的|是|对)?(?:两个都|全部|都|现在)?(?:发送|发吧|发出去|发)(?:吧)?$/u,
  fr: /^(?:oui|ok|d'accord)?\s*(?:envoie|envoyez|envoyer)(?:[\s-]*(?:le|la|les|tout|les deux))*$/u,
  de: /^(?:ja|ok|okay)?\s*(?:bitte\s*)?(?:schick|schicke|sende|senden|abschicken)(?:\s*(?:es|sie|beide|alle|alles|ab|jetzt|bitte))*$/u,
};

const LOOKS: Record<Language, RegExp> = {
  ko: /(?:먼저|일단|한번|내가|좀)?\s*(?:볼게|볼래|볼게요|봐야|보고\s*(?:보내|보낼|결정)|보여\s*줘|확인(?:할게|해\s*볼게|부터))/u,
  en: /\b(?:let me (?:look|see|check|read)|i'?ll (?:look|check|read)|look first|show me|check first)\b/u,
  ja: /(?:先に|まず)?(?:見ます|見せて|確認します|見てから|見る)/u,
  zh: /(?:先看|看看|看一下|我看|给我看|检查)/u,
  fr: /\b(?:je regarde|laisse[sz]?-moi (?:voir|regarder)|montre[sz]?-moi|voyons)/u,
  de: /\b(?:erst ansehen|ich schau|zeig|lass mich (?:sehen|schauen)|erst prüfen)/u,
};

const NOT =
  /(?:지\s*마|지\s*말|안\s*보내|취소|하지\s*마|\bnot\b|\bdon'?t\b|\bno\b|\bnever\b|ない|しない|不要|别|不发|\bpas\b|\bnon\b|\bnicht\b|\bnein\b)/u;

export function reads(line: string, lang: Language): "yes" | "no" | undefined {
  const text = line
    .toLocaleLowerCase()
    .replace(/[.!?,~…。！？、，]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  if (!text || [...text].length > MOST) return undefined;
  // English is typed and said on any desk, as the other answers are.
  const either = (words: Record<Language, RegExp>) => words[lang].test(text) || words.en.test(text);
  const send = /보내|\bsend\b|送|发|envo|schick|send/u.test(text);
  if (send && NOT.test(text)) return "no";
  if (either(LOOKS)) return "no";
  return either(SENDS) ? "yes" : undefined;
}
