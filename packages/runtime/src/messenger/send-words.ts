/**
 * Whether a whole line tells her to send ("보내", "그래 보내줘", "send it"), in the desk's six
 * languages: in the chat only these words, or the button, let a message go out (ADR 0960). A yes
 * alone is asked again, as it may have been about something else. Pure.
 */
import type { Language } from "@endue-ai/bridge";

const YES =
  "(?:응|네|예|어|그래|좋아|좋아요|ok|okay|yes|yep|sure|はい|うん|好|好的|是|oui|d'accord|ja|gut)?";
const SEND: readonly RegExp[] = [
  new RegExp(
    `^${YES}(?:이대로|그대로|바로|지금)?(?:보내|전송)(?:줘|줘요|주세요|요|세요|라|자|해|해줘|해주세요|도돼|도돼요|도됩니다|면돼|면돼요)?$`,
    "u",
  ),
  new RegExp(`^${YES}(?:please)?(?:goaheadand)?send(?:it|that|now|itnow)?(?:please)?$`, "u"),
  new RegExp(
    `^${YES}(?:このまま|そのまま)?(?:送って|送信|送信して)(?:ください|いい|いいよ|ok)?$`,
    "u",
  ),
  new RegExp(`^${YES}(?:请)?(?:就这样)?(?:发送|发吧|发出去|发出|发|寄出)(?:吧)?$`, "u"),
  new RegExp(
    `^${YES}(?:envoie|envoyer|envoyez)(?:le|la|ça)?(?:svp|s'ilteplaît|s'ilvousplaît)?$`,
    "u",
  ),
  new RegExp(
    `^${YES}(?:bitte)?(?:senden|sende|absenden|abschicken|schick|schicke)(?:es|ab|esab)?(?:bitte)?$`,
    "u",
  ),
];
const DONT: readonly RegExp[] = [
  /^(?:아니|아니요|아뇨)?(?:보내|전송하)(?:지마|지마요|지마세요|지말아줘|지말아주세요|지않을래|지말자)$/u,
  /^(?:no)?(?:don't|donot)send(?:it|that)?(?:please)?$/u,
  /^(?:送らないで|送信しないで)(?:ください)?$/u,
  /^(?:不要|别)(?:发送|发)(?:了)?$/u,
  /^(?:non)?(?:ne)?(?:l')?envo(?:ie|yez)pas$/u,
  /^(?:nein)?nicht(?:senden|abschicken)$/u,
];

const plain = (line: string) =>
  line
    .toLowerCase()
    .replace(/[’`]/gu, "'")
    .replace(/[.,!~…。！、，\s-]+/gu, "");

/** "yes" to send it, "no" not to; undefined when the line says neither. */
export function sendWord(line: string): "yes" | "no" | undefined {
  const text = plain(line);
  if (DONT.some((words) => words.test(text))) return "no";
  return SEND.some((words) => words.test(text)) ? "yes" : undefined;
}

const TALK: Record<Language, RegExp> = {
  ko: /^(?:안녕|안녕하세요|하이|고마워|고마워요|감사합니다|감사해요|수고했어|수고했어요|잘했어|잘자|좋아|좋아요|알겠어|알겠어요|그래|응|네|ㅇㅇ|ㅇㅋ|[ㅋㅎㅠ]+)$/u,
  en: /^(?:hi|hello|hey|thanks|thankyou|thx|great|nice|cool|ok|okay|yes|no|goodmorning|goodnight|lol)$/u,
  ja: /^(?:こんにちは|おはよう|こんばんは|ありがとう|ありがとうございます|おつかれ|お疲れ様|了解|はい|うん|おやすみ)$/u,
  zh: /^(?:你好|您好|早上好|晚安|谢谢|谢谢你|辛苦了|好|好的|嗯|知道了|哈+)$/u,
  fr: /^(?:salut|bonjour|bonsoir|merci|super|ok|oui|non|d'accord|bonnenuit)$/u,
  de: /^(?:hallo|hi|gutenmorgen|danke|dankeschön|super|ok|ja|nein|gutenacht)$/u,
};

/** Whether `line` only talks, or asks: she answers it at once, with no word that she starts. */
export function onlyTalk(line: string): boolean {
  if (/[?？]\s*$/u.test(line)) return true;
  const text = plain(line);
  return Object.values(TALK).some((words) => words.test(text));
}
