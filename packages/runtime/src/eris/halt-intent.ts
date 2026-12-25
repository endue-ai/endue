/**
 * A typed "stop everything" or "resume" (JV-10): a desk action, with or without a brain, as the
 * spoken grammar hears it (desk-spoken's StopAll and ResumeAll rules, the desk's six languages).
 * While a task of hers runs, a line that only says stop, cancel or never mind is the same stop
 * (ADR 0886).
 */
export const STOP_ALL = "desk.eris.stop-all";
export const RESUME_ALL = "desk.eris.resume-all";

const STOP = [
  "전부 멈춰",
  "다 멈춰",
  "모두 멈춰",
  "전부 그만",
  "다 그만",
  "모두 그만",
  "전부 중지",
  "전부 정지",
  "stop everything",
  "stop all",
  "stop it all",
  "halt everything",
  "全部止めて",
  "全部ストップ",
  "すべて止めて",
  "全部やめて",
  "全部停止",
  "全部停下",
  "都停下",
  "全都停下",
  "arrête tout",
  "stop tout",
  "tout arrêter",
  "arrêtez tout",
  "alles stoppen",
  "stopp alles",
  "alles anhalten",
  "halt alles an",
];
const RESUME = [
  "재개해",
  "재개",
  "전부 재개해",
  "다 재개해",
  "계속해",
  "멈춤 풀어",
  "resume",
  "resume everything",
  "resume all",
  "carry on",
  "再開して",
  "全部再開して",
  "すべて再開して",
  "再開",
  "全部恢复",
  "恢复",
  "都恢复",
  "恢复一切",
  "reprends tout",
  "reprends",
  "tout reprendre",
  "reprenez tout",
  "alles fortsetzen",
  "fortsetzen",
  "mach weiter",
  "weitermachen",
];

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[.!?,。！？，「」"'“”‘’«»]/g, " ")
    .replace(/\s+/g, "")
    .trim();
const STOPS = new Set(STOP.map(plain));
const RESUMES = new Set(RESUME.map(plain));

/**
 * A whole line that only says stop, cancel or never mind (ADR 0886), with polite endings, in the
 * desk's six languages: "그만", "취소해 주세요", "됐어요", "Cancel that, please", "もういいです",
 * "算了", "Laisse tomber", "Vergiss es". A sentence that only holds such a word is none.
 */
const STOP_WORDS = [
  /^(?:그만(?:해|해요|하세요|해줘|해주세요|하자|요|둬|둬요)?|취소(?:해|해요|해줘|해주세요|하세요|할게|할게요|요|합니다)?|됐(?:어|어요|습니다|다))$/u,
  /^(?:그거|그건|그렇게|이제)?하지(?:마|마요|마라|마세요|말아줘|말아주세요|말라고|말라고요|말라니까)$/u,
  /^(?:please)?(?:stop|stopit|stopthat|cancel|cancelit|cancelthat|dont|dontdothat|nevermind|forgetit|enough|thatsenough)(?:please)?$/u,
  /^(?:やめて|止めて|しないで|ストップ|キャンセル|キャンセルして|もういい)(?:ください|ね|よ|です)?$/u,
  /^(?:请)?(?:停|停下|停止|取消|算了|不用了|别做了|别这样|不要这样)(?:吧|了)?$/u,
  /^(?:stop|arrête|arrêtez|annule|annulez|laissetomber|cestbon|çasuffit|nefaispasça|nefaitespasça)(?:silteplaît|silvousplaît)?$/u,
  /^(?:bitte)?(?:stopp|stop|halt|abbrechen|brichab|vergisses|lassgutsein|lassdas|machdasnicht|schongut|genug|hörauf|hörbitteauf|aufhören)(?:bitte)?$/u,
];

export function stopWord(text: string): boolean {
  const line = plain(text);
  return line.length > 0 && STOP_WORDS.some((words) => words.test(line));
}

/**
 * The command a line is, when it says "stop everything" or "resume"; else null. While a task of
 * hers runs (`working`), a whole stop line is "stop everything" too (ADR 0886).
 */
export function haltIntent(
  text: string,
  working = false,
): typeof STOP_ALL | typeof RESUME_ALL | null {
  const line = plain(text);
  if (STOPS.has(line) || (working && stopWord(text))) return STOP_ALL;
  if (RESUMES.has(line)) return RESUME_ALL;
  return null;
}
